export const identity = (r) =>
  JSON.stringify([r.id, r.sample, r.hashes.config, r.hashes.table, r.hashes.rays ?? null]);
export function snapshot(rings, s, event) {
  const ring = rings[s.ring],
    row = ring.spectra[s.bin],
    ray = row.rays[s.ray];
  return {
    source: identity(ring),
    nm: row.wavelength_nm,
    photon: ray?.id ?? null,
    branch: ray?.branch ?? null,
    event: ray ? event : null,
  };
}
export function resolve(rings, key) {
  const ring = rings.findIndex((r) => identity(r) === key.source);
  const bin = rings[ring]?.spectra.findIndex((x) => x.wavelength_nm === key.nm) ?? -1;
  if (bin < 0) return null;
  const rays = rings[ring].spectra[bin].rays;
  if (!rays.length) return key.photon === null ? { ring, bin, ray: 0, index: 0 } : null;
  const ray = rays.findIndex((r) => r.id === key.photon && r.branch === key.branch);
  if (ray < 0) return null;
  const index = key.event ?? rays[ray].pts.length - 1;
  return Number.isSafeInteger(index) && index >= 0 && index < rays[ray].pts.length
    ? { ring, bin, ray, index }
    : null;
}
export function binFor(ring, nm) {
  const i = ring.spectra.findIndex((q) => q.wavelength_nm === nm);
  return i < 0 ? 0 : i;
}
export function selection(db) {
  const s = { ring: 0, bin: binFor(db.rings[0], 900), ray: 0, index: 0 };
  const ring = () => db.rings[s.ring],
    run = () => ring().spectra[s.bin],
    wave = () => run().wavelength_nm;
  const ray = () => run().rays[s.ray],
    last = () => (ray()?.pts.length ?? 1) - 1;
  const radius = () => ring().radius;
  function reset(rings, nm = 900) {
    if (!rings.length || rings.some((r) => !r.spectra.length)) throw Error('没有可用的仪器读数');
    db.rings = rings;
    Object.assign(s, { ring: 0, bin: binFor(rings[0], nm), ray: 0, depth: 1.25 });
    s.index = last();
  }
  function choose(prop, value) {
    if (prop === 'ring') s.bin = binFor(db.rings[value], wave());
    if (prop !== 'ray') {
      s.depth = 1.25;
      s.ray = 0;
    }
    s[prop] = value;
    s.index = last();
  }
  return { db, s, ring, run, wave, radius, ray, last, choose, reset };
}
