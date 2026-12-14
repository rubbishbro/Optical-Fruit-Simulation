// Numeric, single-detector CSV written by fruitsim_cli. Units are part of the schema.
const instrument =
  'wavelength_nm,launched_photons,detected_photon_count,detected_weight,detected_specular_weight,detected_diffuse_weight,detection_efficiency,detected_reflectance,detected_penetration_mean_mm,detected_penetration_median_mm,weighted_mean_total_path_mm,weighted_mean_skin_path_mm,weighted_mean_flesh_path_mm,skin_path_fraction,flesh_path_fraction';
const traces =
  'wavelength_nm,photon_id,event,x_mm,y_mm,z_mm,weight,region,detector_accepted,detector_accepted_at_event';
function requireValue(ok, loc, why) {
  if (!ok) throw Error(loc + ' · ' + why);
}
function numeric(text, name, header, consume) {
  const lines = text.trimEnd().split(/\r?\n/),
    fields = header.split(',');
  requireValue(lines[0] === header, name + ':1', '列名、顺序或单位不匹配');
  for (let i = 1; i < lines.length; i++) {
    const loc = name + ':' + (i + 1),
      cells = lines[i].split(',');
    requireValue(cells.length === fields.length, loc, '列数错误');
    const values = cells.map((s, j) => {
      const v = Number(s);
      requireValue(
        /^-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(s) && Number.isFinite(v),
        loc,
        fields[j] + ' 非有限数值或缺项'
      );
      return v;
    });
    consume(values, loc, fields);
  }
}
export function geometry(cfg) {
  const {
    domain: d,
    source: s,
    instrument: { detector: t },
  } = cfg;
  const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  return (
    d.type === 'layered_sphere' &&
    eq(d.center_mm, [0, 0, 0]) &&
    d.exterior_refractive_index === 1 &&
    eq(
      d.layers_inner_to_outer.map((l) => [l.name, l.outer_radius_mm]),
      [
        ['flesh', 39],
        ['skin', 40],
      ]
    ) &&
    s.type === 'ring' &&
    s.spatial_sampling === 'uniform_area' &&
    s.ring_width_mm === 0.5 &&
    s.direction_mode === 'aim_at' &&
    eq(s.target_mm, [0, 0, 0]) &&
    eq(s.center_mm, [0, 0, -45]) &&
    eq(s.plane_normal, [0, 0, 1]) &&
    t.enabled &&
    t.type === 'circular' &&
    t.radius_mm === 1 &&
    t.numerical_aperture === 0.5 &&
    eq(t.axis, [0, 0, 1]) &&
    eq(t.center_mm, [0, 0, -40.2])
  );
}
function addPoint(ray, xyz, w, region) {
  const a = ray.previous;
  if (a) {
    const delta = xyz.map((v, j) => v - a[j]),
      len = Math.hypot(...delta);
    const u = Math.min(
      1,
      Math.max(0, -delta.reduce((s, v, j) => s + v * a[j], 0) / Math.max(len * len, 1e-30))
    );
    ray.depth = Math.max(ray.depth, 40 - Math.hypot(...delta.map((v, j) => a[j] + v * u)));
    ray.length += len;
    if (ray.pts.at(-1)[4] === 1) ray.skin += len;
  }
  ray.pts.push([...xyz.map((v) => Math.round(v * 1e4)), Math.round(w * 1e6), region]);
  ray.previous = xyz;
  ray.w = w;
}
function readRays(text, rows, loc) {
  let active = null,
    current;
  const seen = new Set();
  numeric(text, loc, traces, ([nm, id, i, x, y, z, w, region, accepted, mirror], line) => {
    const row = rows.get(nm);
    requireValue(
      row &&
        Number.isSafeInteger(id) &&
        id >= 0 &&
        id < row.launched_photons &&
        accepted === 1 &&
        [0, 1].includes(mirror) &&
        w >= 0 &&
        Number.isSafeInteger(Math.round(w * 1e6)),
      line,
      '波长、光子编号、权重或接收标志错误'
    );
    const key = [nm, id, mirror].join('/');
    if (i === 0) {
      requireValue(!active && !seen.has(key), line, '轨迹未结束或重复光子 ' + key);
      seen.add(key);
      current = key;
      active = { id, branch: mirror ? 'specular' : 'diffuse', depth: 0, length: 0, skin: 0, pts: [] };
      row.rays.push(active);
    }
    requireValue(
      active && key === current && i === active.pts.length,
      line,
      '事件编号不连续或轨迹错位'
    );
    const r = Math.hypot(x, y, z);
    requireValue(
      (i !== 0 || region === (mirror ? -1 : 1)) &&
        (region === -1
          ? Math.abs(r - 40) < 1e-4
          : region === 1
            ? r >= 38.9999 && r <= 40.0001
            : region === 0 && r <= 39.0001),
      line,
      '区域编号或坐标错误'
    );
    addPoint(active, [x, y, z], w, region);
    if (region === -1) {
      delete active.previous;
      active = null;
    }
  });
  requireValue(!active, loc + ':EOF', '轨迹被截断');
}
export function readPhysical({ id, sample, config, table, rays = null, hashes }) {
  const loc = id + '/effective_config.json';
  const cfg = JSON.parse(config),
    waves = cfg.spectra.map((q) => q.wavelength_nm),
    limit = cfg.scoring.detector_trajectory_limit ?? 0;
  requireValue(
    waves.length &&
      waves.every((v) => Number.isFinite(v) && v > 0) &&
      new Set(waves).size === waves.length,
    loc,
    '波长为空、重复或非法'
  );
  requireValue(
    ['cpu', 'cuda'].includes(cfg.session.backend) &&
      Number.isSafeInteger(cfg.session.seed) &&
      cfg.session.seed >= 0,
    loc,
    '后端或种子不支持'
  );
  const radius = cfg.source.ring_radius_mm;
  requireValue(
    Number.isFinite(radius) && radius >= 0 && Number.isSafeInteger(limit) && limit >= 0,
    loc,
    '光环半径或轨迹上限错误'
  );
  const compatible = geometry(cfg);
  const rows = new Map(),
    file = id + '/instrument.csv',
    trace = id + '/detector_rays.csv';
  numeric(table, file, instrument, (values, line, fields) => {
    const [nm, n, count, weight, spec, diff, eff, refl] = values;
    requireValue(waves.includes(nm) && !rows.has(nm), line, '重复或未配置的波长 ' + nm);
    requireValue(
      values.every((v) => v >= 0) &&
        Number.isSafeInteger(n) &&
        n > 0 &&
        n === cfg.session.photons_per_wavelength &&
        Number.isSafeInteger(count) &&
        (count !== 0 || weight === 0),
      line,
      '计数或读数错误'
    );
    requireValue(
      Math.abs(spec + diff - weight) < 1e-8 &&
        Math.abs(weight / n - refl) < 1e-10 &&
        Math.abs(eff - refl) < 1e-10,
      line,
      '权重与反射率不一致'
    );
    const row = Object.fromEntries(fields.map((k, j) => [k, values[j]]));
    rows.set(nm, { ...row, rays: [], line });
  });
  for (const nm of waves) requireValue(rows.has(nm), file + ':EOF', '缺少 ' + nm + ' nm');
  if (rays !== null) {
    requireValue(compatible, loc, '此装置暂不支持轨迹投影');
    readRays(rays, rows, trace);
  }
  const spectra = [...rows.values()].sort((a, b) => a.wavelength_nm - b.wavelength_nm);
  for (const row of spectra) {
    const count = row.detected_photon_count,
      saved = row.rays.length;
    const at = row.line + ' / ' + row.wavelength_nm + ' nm';
    delete row.line;
    if (rays !== null)
      requireValue(saved === Math.min(limit, count), trace + ':EOF / ' + at, '轨迹数量不符');
    row.coverage = !count ? 'zero' : !saved ? 'missing' : saved === count ? 'full' : 'sampled';
    row.rays.sort((a, b) => a.id - b.id || a.branch.localeCompare(b.branch));
    const total = row.rays.reduce((sum, r) => sum + r.w, 0);
    requireValue(total <= row.detected_weight + 1e-7, at, '样本权重超过接收总量');
    if (row.coverage === 'full') {
      requireValue(Math.abs(total - row.detected_weight) < 1e-7, at, '轨迹权重与原表不一致');
      if (total > 0)
        for (const [field, target] of [
          ['length', 'weighted_mean_total_path_mm'],
          ['skin', 'weighted_mean_skin_path_mm'],
          ['depth', 'detected_penetration_mean_mm'],
        ]) {
          const mean = row.rays.reduce((s, r) => s + r.w * r[field], 0) / total;
          requireValue(Math.abs(mean - row[target]) < 0.0002, at, target + ' 与轨迹不符');
        }
    }
  }
  return {
    id,
    sample,
    radius,
    backend: cfg.session.backend,
    seed: String(cfg.session.seed),
    compatible,
    hashes,
    sha: hashes.table,
    spectra,
  };
}
