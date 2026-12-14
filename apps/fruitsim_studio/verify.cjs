const fs = require('node:fs'),
  assert = require('node:assert/strict'),
  esbuild = require('esbuild');
const mod = {};
new Function(
  'module',
  esbuild.buildSync({
    entryPoints: ['viewer/analysis.js'],
    bundle: true,
    format: 'cjs',
    write: false,
  }).outputFiles[0].text
)(mod);
const { eventRegion, segmentRegion } = mod.exports;
const read = (f) => fs.readFileSync(f, 'utf8');
function verify(db) {
  const report = {
    rows: 0,
    rays: 0,
    events: 0,
    internal: 0,
    crossings: 0,
    segments: 0,
    wrongEvents: 0,
    wrongSegments: 0,
  };
  assert.equal(db.rings.length, 2);
  for (const radius of [5, 8]) {
    const base = 'inputs/run' + radius + '/';
    const ring = db.rings.find((x) => x.id === 'run' + radius);
    assert(ring);
    assert.equal(ring.radius, radius);
    const table = read(base + 'instrument.csv')
      .trim()
      .split(/\r?\n/);
    const header = table.shift().split(',');
    assert.equal(ring.spectra.length, table.length);
    const byWave = new Map(ring.spectra.map((q) => [q.wavelength_nm, q]));
    const rays = new Map();
    for (const [i, row] of table.entries()) {
      const values = row.split(',').map(Number),
        q = byWave.get(values[0]);
      for (const [j, k] of header.entries())
        assert.equal(q?.[k], values[j], base + 'instrument.csv:' + (i + 2) + ' ' + k);
      report.rows++;
      for (const ray of q.rays) {
        const id = [q.wavelength_nm, ray.id].join('/');
        assert(!rays.has(id));
        rays.set(id, ray);
        report.rays++;
      }
    }
    let prev;
    for (const row of read(base + 'detector_rays.csv')
      .trim()
      .split(/\r?\n/)
      .slice(1)) {
      const [nm, id, i, x, y, z, w, region] = row.split(',').map(Number);
      const ray = rays.get(nm + '/' + id),
        p = ray.pts[i];
      report.events++;
      assert.deepEqual(
        p.slice(0, 4),
        [x, y, z, w].map((v, j) => Math.round(v * (j === 3 ? 1e6 : 1e4)) || 0)
      );
      if (eventRegion(p) !== region) report.wrongEvents++;
      if (i > 0) {
        report.segments++;
        if (segmentRegion(ray, i - 1) !== prev) report.wrongSegments++;
        if (region !== -1) {
          report.internal++;
          if (prev !== region) report.crossings++;
        }
      }
      prev = region;
    }
    assert.equal(
      [...rays.values()].reduce((s, r) => s + r.pts.length, 0),
      read(base + 'detector_rays.csv')
        .trim()
        .split('\n').length - 1
    );
  }
  assert.deepEqual(report, {
    rows: 12,
    rays: 369,
    events: 142441,
    internal: 141703,
    crossings: 1562,
    segments: 142072,
    wrongEvents: 0,
    wrongSegments: 0,
  });
  return report;
}
const html = read(process.argv[2] || 'Fruitsim-Studio.html');
const db = JSON.parse(
  html.match(/<script id="source" type="application\/json">([\s\S]*?)<\/script>/)[1]
);
const { rings, refits, ...lesson } = db;
assert.deepEqual(lesson, JSON.parse(read('inputs/ml.json')));
assert.deepEqual(refits, JSON.parse(read('ml/refits.json')));
const holdout = new Set(lesson.val);
for (const { train, test, columns } of refits) {
  const trainingGroups = new Set(train.map((i) => lesson.groups[i]));
  assert.equal(train.length, 60);
  assert.equal(test.length, 20);
  assert.deepEqual(new Set([...train, ...test]), new Set(lesson.fit));
  assert(test.every((i) => !trainingGroups.has(lesson.groups[i]) && !holdout.has(i)));
  assert(columns.every((col) => Number.isInteger(col) && col >= 0 && col < lesson.wave.length));
}
assert.deepEqual(
  refits.flatMap((f) => f.test).sort((a, b) => a - b),
  lesson.fit
);
const report = verify(db);
const [a, b] = db.rings[0].spectra;
[a.wavelength_nm, b.wavelength_nm] = [b.wavelength_nm, a.wavelength_nm];
assert.throws(() => verify(db), /instrument.csv:2/);
console.log('Verified HTML against CSV, swapped labels rejected', report);
