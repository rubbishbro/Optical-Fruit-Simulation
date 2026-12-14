import fs from 'node:fs';
import assert from 'node:assert/strict';
import { readPhysical } from './viewer/physical.mjs';
const read = (f) => fs.readFileSync('fixtures/' + f, 'utf8');
export const source = {
  id: 'cap4',
  sample: 'PHYS-cap4',
  config: read('effective_config.json'),
  table: read('instrument.csv'),
  rays: read('detector_rays.csv'),
  hashes: { table: 'fixture' },
};
const { config, table, rays } = source;
const simulate = (changes) => readPhysical({ ...source, ...changes });
const [head, first, ...others] = table.trim().split('\n');
assert.equal(table, fs.readFileSync('inputs/run5/instrument.csv', 'utf8'));
const cap = simulate({}),
  row = cap.spectra[4];
assert.equal(row.detected_photon_count, 45);
assert.equal(row.coverage, 'sampled');
assert.equal(row.rays.length, 4);
assert.equal(row.rays.reduce((s, r) => s + r.w, 0).toFixed(6), '2.677913');
assert.equal(row.detected_weight.toFixed(6), '27.815625');
assert.deepEqual(simulate({ table: [head, ...others.reverse(), first].join('\n') }), cap);
for (const [bad, re] of [
  [head + '\n' + first, /EOF/],
  [table + first, /重复/],
  [table.replace('nm', 'um'), /:1/],
  [table.replace('500,', 'NaN,'), /:2/],
  [table.replace('500,', '700.5,'), /:2/],
  [table.replace('500,', ', '), /:2/],
])
  assert.throws(() => simulate({ table: bad }), re);
assert.throws(() => simulate({ rays: rays.replace(/,1,/, ',99,') }), /detector_rays/);
assert.throws(() => simulate({ rays: rays.trim().split('\n').slice(0, -1).join('\n') }), /EOF/);
assert.throws(() => simulate({ rays: rays.replace(/\n500,/, '\n600,') }), /detector_rays/);
const cfg = JSON.parse(config);
cfg.spectra = cfg.spectra.slice(0, 1);
const single = {
  config: JSON.stringify(cfg),
  table: head + '\n500,20000,1,0.1,0.1,0,0.000005,0.000005,0,0,0,0,0,0,0',
  rays: rays.split('\n')[0] + '\n500,1,0,0,0,-40,0.1,-1,1,1',
};
const mirror = simulate(single);
assert.equal(mirror.spectra[0].rays[0].branch, 'specular');
const zero = simulate({
  ...single,
  table: head + '\n500,20000,' + Array(13).fill(0).join(','),
  rays: null,
});
assert.equal(zero.spectra[0].coverage, 'zero');
const missing = simulate({ rays: null });
assert.equal(missing.spectra[4].coverage, 'missing');
assert.equal(missing.spectra[4].detected_weight, row.detected_weight);
assert.throws(() => simulate({ table: head }), /EOF/);
console.log(
  'Passed: cap4, shuffled, duplicate, missing, wrong unit, invalid numbers, bad event, truncated trace, wavelength, mirror, zero, absent, empty.'
);
export const examples = { cap, missing, zero, mirror };
import { snapshot, resolve, selection } from './viewer/selection.mjs';
const db = { rings: [cap, missing] },
  m = selection(db);
const key = snapshot(db.rings, m.s, 2);
assert.equal(resolve(db.rings, key).index, 2);
const reordered = {
  ...cap,
  spectra: cap.spectra.toReversed().map((q) => ({ ...q, rays: q.rays.toReversed() })),
};
assert.deepEqual(resolve([reordered], key), { ring: 0, bin: 1, ray: 3, index: 2 });
assert.equal(resolve([{ ...cap, hashes: { ...cap.hashes, config: 'changed' } }], key), null);
assert.throws(() => m.reset([]), /没有可用/);
m.reset([mirror]);
assert.equal(m.wave(), 500);
assert.equal(m.last(), 0);
import { latest } from './viewer/runs.mjs';
let finish;
const issue = latest(),
  done = [],
  record = (v) => done.push(v);
const slow = issue(
  () =>
    new Promise((r) => {
      finish = r;
    }),
  record,
  record
);
await issue(() => Promise.resolve('B'), record, record);
finish('A');
await slow;
assert.deepEqual(done, ['B']);
console.log('PASS: identity across reordering, stale results discarded.');

const cancelled = issue(
  () =>
    new Promise((resolve) => {
      finish = resolve;
    }),
  record,
  record
);
issue.cancel();
finish('cancelled');
await cancelled;
assert.deepEqual(done, ['B']);
console.log('PASS: cancelled load cannot publish a late result.');
