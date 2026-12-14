import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { readPhysical } from './viewer/physical.mjs';
const pins = JSON.parse(fs.readFileSync('inputs/sha256.json'));
function read(path) {
  const raw = fs.readFileSync(path);
  if (createHash('sha256').update(raw).digest('hex') !== pins[path])
    throw Error(path + ' SHA-256 校验失败');
  return raw.toString('utf8');
}
const db = JSON.parse(read('inputs/ml.json'));
const experiment = JSON.parse(read('ml/experiment.json'));
if (
  experiment.schema_version !== 3 ||
  db.sha !== pins['ml/experiment.json'] ||
  db.experiment !== experiment.experiment_id ||
  db.seed !== experiment.random_seed
)
  throw Error('inputs/ml.json 与 v3 实验记录不匹配');
db.refits = JSON.parse(read('ml/refits.json'));
db.rings = ['run5', 'run8'].map((id) => {
  const src = { id, sample: 'CPU-' + id, hashes: {} };
  for (const [key, name] of Object.entries({
    table: 'instrument.csv',
    config: 'effective_config.json',
    rays: 'detector_rays.csv',
  })) {
    const path = 'inputs/' + id + '/' + name;
    src[key] = read(path);
    src.hashes[key] = pins[path];
  }
  return readPhysical(src);
});
fs.writeFileSync('data.json', JSON.stringify(db));
