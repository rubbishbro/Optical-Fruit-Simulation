import { readPhysical } from './physical.mjs';
const schema = {
  config: ['cpp_effective_config', 'simulation_provenance', 'application/json'],
  table: ['cpp_instrument', 'detector_spectrum', 'text/csv'],
  sample: ['physical_samples', 'sample_table', 'text/csv'],
  spectrum: ['physical_spectra', 'detector_spectrum_table', 'text/csv'],
  rays: ['cpp_detector_rays', 'detector_trajectories', 'text/csv'],
};
const fail = (msg) => {
  throw Error(msg);
};
async function get(url, signal) {
  const response = await fetch(url, { signal, cache: 'no-store', redirect: 'error' });
  if (!response.ok) fail(url + ' · HTTP ' + response.status);
  return response;
}
async function download(entry, signal) {
  const bytes = await (await get(entry.url, signal)).arrayBuffer();
  if (!crypto.subtle) fail('请通过 localhost 或 HTTPS 核对摘要');
  const sum = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (b) =>
    b.toString(16).padStart(2, '0')
  ).join('');
  if (sum !== entry.sha256 || bytes.byteLength !== entry.size)
    fail(entry.artifact_id + ' · SHA-256 或文件长度校验失败');
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}
// Canonical single-sample physical adapter. The raw instrument table is authoritative.
function checkSample(id, sample, spectrum, ring) {
  const lines = sample.trimEnd().split(/\r?\n/);
  if (
    lines.length !== 2 ||
    lines[0] !== 'sample_id,fruit_id,batch_id,source_type,target_name,target_status,target_value,notes'
  )
    fail('samples.csv:1 · 需要单样本物理实验');
  const [key, fruit, batch, type, , status, target] = lines[1].split(',');
  if (
    key !== 'PHYS-' + id ||
    fruit !== key ||
    !batch ||
    type !== 'synthetic_physics' ||
    status !== 'not_available' ||
    target !== ''
  )
    fail('samples.csv:2 · 样本或标签来源不符');
  const [header, ...rows] = spectrum.trimEnd().split(/\r?\n/);
  const fields =
    'sample_id,fruit_id,batch_id,source_type,wavelength_nm,detected_reflectance,detected_weight,detection_efficiency,detected_penetration_mean_mm,detected_penetration_median_mm,skin_path_fraction,flesh_path_fraction';
  if (header !== fields) fail('spectra.csv:1 · 表头或单位错误');
  const byNm = new Map(ring.spectra.map((q) => [q.wavelength_nm, q]));
  for (const [i, text] of rows.entries()) {
    const cells = text.split(','),
      row = byNm.get(+cells[4]);
    if (
      !row ||
      cells.length !== 12 ||
      [key, fruit, batch, type].some((v, j) => v !== cells[j]) ||
      fields
        .split(',')
        .slice(4)
        .some((k, j) => !cells[j + 4].trim() || row[k] !== Number(cells[j + 4]))
    )
      fail('spectra.csv:' + (i + 2) + ' · 样本或仪器读数不符');
    byNm.delete(row.wavelength_nm);
  }
  if (byNm.size) fail('spectra.csv:EOF · 波长缺失');
}
export async function openRun(id, signal) {
  if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,95}$/.test(id)) fail('Run ID 格式错误');
  const path = '/api/runs/' + id;
  const summary = await (await get(path, signal)).json();
  if (
    summary.run_id !== id ||
    summary.state !== 'completed' ||
    !summary.succeeded ||
    summary.source_type !== 'synthetic_physics' ||
    summary.schema_version !== 1
  )
    fail('需要已完成的物理 Run，且编号必须一致');
  const entries = {};
  for (const [k, [name, role, mime]] of Object.entries(schema)) {
    const matches = summary.artifacts.filter((e) => e.artifact_id === name);
    if (k === 'rays' && !matches.length) continue;
    const e = matches[0];
    if (
      matches.length !== 1 ||
      e.role !== role ||
      e.media_type !== mime ||
      e.url !== path + '/artifacts/' + name ||
      !/^[a-f0-9]{64}$/.test(e.sha256)
    )
      fail(name + ' · 产物缺失、重复或来源不符');
    entries[k] = e;
  }
  const [config, table, sample, spectrum] = await Promise.all(
    ['config', 'table', 'sample', 'spectrum'].map((k) => download(entries[k], signal))
  );
  const hashes = Object.fromEntries(
    Object.entries(entries)
      .filter(([k]) => k !== 'rays')
      .map(([k, e]) => [k, e.sha256])
  );
  const input = { id, sample: 'PHYS-' + id, config, table, hashes };
  const ring = readPhysical(input);
  if (String(summary.seed) !== ring.seed) fail('effective_config.json · 种子与 Run 不符');
  checkSample(id, sample, spectrum, ring);
  const load =
    entries.rays && ring.compatible
      ? async (signal) => {
          const rays = await download(entries.rays, signal);
          return readPhysical({ ...input, rays, hashes: { ...hashes, rays: entries.rays.sha256 } });
        }
      : null;
  return { ring, load };
}
// Cancellation saves work. The generation check also covers late parsing or digest completion.
export function latest() {
  let serial = 0,
    request;
  async function issue(task, onSuccess, onError) {
    request?.abort();
    request = new AbortController();
    const token = ++serial;
    try {
      const result = await task(request.signal);
      if (token === serial) onSuccess(result);
    } catch (e) {
      if (token === serial) onError(e);
    }
  }
  issue.cancel = () => {
    ++serial;
    request?.abort();
  };
  return issue;
}
