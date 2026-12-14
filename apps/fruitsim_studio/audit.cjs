const fs = require('fs'),
  assert = require('node:assert/strict'),
  esbuild = require('esbuild');
const src = esbuild.buildSync({
  entryPoints: ['viewer/analysis.js'],
  bundle: true,
  format: 'cjs',
  write: false,
}).outputFiles[0].text;
const api = {};
new Function('module', src)(api);
const { mapPaths, distance, position } = api.exports;
const db = JSON.parse(fs.readFileSync('data.json', 'utf8'));
let count = 0,
  pts = 0,
  entryDeviation = 0,
  exitDeviation = 0;
const stats = [];
for (const [i, ring] of db.rings.entries())
  for (const spec of ring.spectra) {
    const { rays } = spec;
    assert.equal(new Set(rays.map((p) => p.id)).size, rays.length);
    const map = mapPaths(rays);
    assert(Math.abs(map.weight - spec.detected_weight) < 1e-7);
    assert(Math.abs(map.weight / 20000 - spec.detected_reflectance) < 1e-9);
    assert(Math.abs(map.bins.reduce((v, a) => v + a, 0) - 1) < 1e-9);
    const err = Math.abs(map.sum / map.weight - spec.weighted_mean_total_path_mm);
    assert(err < 0.001);
    const peak = map.peak;
    let depth = 0;
    for (const ray of rays) {
      count++;
      pts += ray.pts.length;
      const e = position(ray.pts[0]),
        u = position(ray.pts.at(-1));
      assert(e[1] > 0 && u[1] > 0);
      entryDeviation = Math.max(entryDeviation, Math.abs(distance(e) - 40));
      exitDeviation = Math.max(exitDeviation, Math.abs(distance(u) - 40));
      const radius = (45 * Math.hypot(e[0], e[2])) / e[1];
      assert(Math.abs(radius - (i ? 8 : 5)) <= 0.251);
      assert(Math.abs(ray.pts.at(-1)[3] / 1e6 - ray.w) < 1e-6);
      depth += ray.depth * ray.w;
    }
    assert(Math.abs(depth / map.weight - spec.detected_penetration_mean_mm) < 0.0002);
    stats.push({
      ring: i ? 8 : 5,
      nm: spec.wavelength_nm,
      count: rays.length,
      voxels: map.list.length,
      peak,
      err,
      deep: map.bins.slice(3).reduce((a, b) => a + b, 0),
      weight: map.weight,
      mean: map.sum / map.weight,
    });
  }
assert(count === 369 && entryDeviation < 0.0001 && exitDeviation < 0.0001);
const report = {
  count,
  pts,
  entryDeviation,
  exitDeviation,
  maxPathError: Math.max(...stats.map((r) => r.err)),
  stats,
};
fs.writeFileSync('audit.json', JSON.stringify(report, null, 2));
console.log(JSON.stringify(report).slice(0, 289));
