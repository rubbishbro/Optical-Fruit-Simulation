const { launchBrowser } = require('./browser-support.cjs'),
  assert = require('node:assert/strict'),
  path = require('path'),
  db = require('./inputs/ml.json');
(async () => {
  const b = await launchBrowser();
  try {
    const p = await b.newPage({ viewport: { width: 1440, height: 990 } });
    const errors = [];
    p.on('pageerror', (e) => {
      errors.push(e.message);
      console.log(e.stack.slice(0, 480));
    });
    p.setDefaultTimeout(6000);
    await p.goto('file://' + path.resolve('Fruitsim-Studio.html'));
    await p.click('nav [data-mode=lab]');
    const f = p.frameLocator('#lab'),
      el = (k) => f.locator(k),
      click = (k) => {
        return el(k).click();
      },
      txt = (k) => el(k).innerText();
    const mode = async (k) => {
      const item = el('[data-view=' + k + ']');
      if (!(await item.isVisible())) {
        const stage = await item.evaluate((b) => b.parentNode.getAttribute('aria-labelledby'));
        await click('#' + stage);
      }
      await item.click();
    };
    await mode('raw');
    await click('#lineage');
    await click('[data-scene=snv]');
    for (const k of ['snv', 'cars', 'pls', 'pca', 'svr', 'rf', 'sg', 'mlr', 'standard', 'metrics']) {
      await mode(k);
      await click('#next');
      await click('#derivation');
      await click('#dismiss');
    }
    await mode('compare');
    await click('#lineage');
    await p.screenshot({ path: 'lineage.png' });
    await click('#dismiss');
    assert(await el('[data-view=metrics]').isDisabled());
    const go = async (j) => click('[data-index="' + j + '"]');
    const select = async (j) =>
      el('#wave').evaluate((a, v) => {
        a.value = v;
        a.dispatchEvent(new Event('input', { bubbles: true }));
      }, j);
    const leakage = async () => {
      const s = await txt('body');
      assert(!/留出 RMSE|留出 R²|合成目标\s*\d|留出残差|NaN|undefined/.test(s), s.slice(0, 230));
      for (const m of Object.values(db.flows)) assert(!s.includes(m.rmse.toFixed(6)));
    };
    for (let j = 0; j < 8; j++) {
      await select(j);
      await leakage();
    }
    await select(1);
    await go(1);
    assert.match(await txt('#stats'), /2 \/ 4/);
    await p.screenshot({ path: 'blind.png' });
    await go(2);
    await click('#derivation');
    await leakage();
    await click('#dismiss');
    await click('#confirmFlow');
    await go(1);
    assert.match(await txt('#stats'), new RegExp(db.flows.sg.rmse.toFixed(6)));
    await click('#right');
    await click('#nextS');
    assert.match(await txt('#trialNote'), /SG/);
    assert(!(await txt('body')).includes(db.flows.pls.rmse.toFixed(6)));
    await p.screenshot({ path: 'locked.png' });
    await click('#lecture');
    await go(3);
    assert(await el('[data-view=metrics]').isEnabled());
    await click('#restart');
    await leakage();
    for (const width of [390, 320]) {
      await p.setViewportSize({ width, height: 870 });
      await p.waitForTimeout(200);
      assert(await el('body').evaluate((a) => a.scrollWidth <= a.clientWidth + 2));
    }
    assert.deepEqual(errors, []);
    console.log(
      'PASS: v3 chain, 8 blind candidates, no early reveal in chart/derivation, locked SG, separate lecture, restart, phone.'
    );
  } catch (e) {
    console.log(e.message.slice(0, 500));
    throw e;
  } finally {
    await b.close();
  }
})();
