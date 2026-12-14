const assert = require('node:assert/strict');
const { withRunPage } = require('./browser-support.cjs');

withRunPage(async ({ p, click, mode, text, submit, run }) => {
  const lab = p.frameLocator('#lab');
  const choose = (s) => lab.locator(s).click();
  const failures = [];
  await mode('photon');
  await click('#sync');
  await lab.locator('#time').evaluate((el) => {
    el.value = 7.5;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const projected = await p.frames()[1].evaluate(() => window.projection.read().event);
  await choose('#stage-1');
  await mode('photon');
  const resumed = Number(await p.inputValue('#progress'));
  if (projected !== resumed) failures.push('event ' + projected + ' became ' + resumed);
  await mode('lab');
  await choose('#stage-5');
  await choose('[data-view=compare]');
  await choose('#confirmFlow');
  const before = await lab.locator('#trialNote').innerText();
  assert.match(before, /已锁定/);
  await run('traced-05');
  await mode('lab');
  await lab.locator('#title').waitFor();
  if (
    !(await lab.locator('#trialNote').isVisible()) ||
    before !== (await lab.locator('#trialNote').innerText())
  )
    failures.push('physical run reset the ML decision');
  await mode('section');
  await click('#openRun');
  await submit('does-not-exist');
  await p.waitForFunction(() => document.querySelector('#runMessage').textContent.includes('失败'));
  if (await p.isDisabled('#closeRuns')) failures.push('failed import traps current run');
  else {
    await click('#closeRuns');
    assert.equal(await text('#status'), 'traced-05');
    await click('#loadTraces');
    await p.waitForSelector('#loadTraces', { state: 'hidden' });
    await mode('lab');
    assert.equal(await lab.locator('#trialNote').innerText(), before);
    await choose('#stage-0');
    assert.match(await lab.locator('#context').innerText(), /抽样 4 \/ 45/);
  }
  assert.deepEqual(failures, []);
}).then(() => {
  console.log(
    'PASS: event across lessons, locked ML choice across runs, failed load recovery, refreshed projection'
  );
});
