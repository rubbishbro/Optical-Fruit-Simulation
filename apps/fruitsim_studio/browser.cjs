const { launchBrowser } = require('./browser-support.cjs'),
  path = require('path'),
  assert = require('node:assert/strict');
(async () => {
  const b = await launchBrowser();
  const file = 'file://' + path.resolve('Fruitsim-Studio.html');
  try {
    const p = await b.newPage({ viewport: { width: 1440, height: 940 }, deviceScaleFactor: 1 }),
      errors = [];
    p.setDefaultTimeout(7000);
    p.on('pageerror', (e) => {
      console.log(e.message.slice(0, 210));
      errors.push(e.message.slice(0, 100));
    });
    p.on('request', (r) => {
      if (/^https?:/.test(r.url())) errors.push('network');
    });
    const click = (s) => p.click(s),
      txt = (s) => p.textContent(s);
    const mode = (k) => click('nav [data-mode=' + k + ']');
    const set = (sel, val) =>
      p.locator(sel).evaluate((el, v) => {
        el.value = v;
        el.dispatchEvent(new Event('input', { bubbles: true }));
      }, val);
    const shot = async (n) => {
      await p.mouse.move(0, 0);
      await p.waitForTimeout(420);
      await p.screenshot({ path: n + '.png', fullPage: true });
    };
    await p.goto(file);
    await p.waitForSelector('[data-ready=true]');
    assert(+(await p.getAttribute('#view', 'data-error')) < 0.0001);
    await shot('rig');
    await click('[data-part=sensor]');
    await click('#focus');
    await click('#reset');
    await click('#plus');
    await click('#minus');
    await set('[data-option=offset]', 22);
    await click('[data-option=guides]');
    await click('[data-option=guides]');
    await shot('exploded');
    await click('#go');
    await shot('section');
    await click('[data-option=close]');
    await shot('zoomed');
    await mode('photon');
    await shot('photon');
    await click('#play');
    await p.waitForTimeout(550);
    await click('#play');
    assert((await p.inputValue('#progress')) > 0);
    await set('#progress', 20);
    assert.equal(await p.inputValue('#progress'), '20');
    await click('#forward');
    assert.equal(await p.inputValue('#progress'), '21');
    await click('#back');
    await click('#sync');
    const inner = p.frameLocator('#lab');
    await inner.locator('[data-view=signal][aria-pressed=true]').waitFor();
    assert.equal(await inner.locator('#nm').textContent(), '#1325');
    await shot('projected');
    await mode('photon');
    assert.equal(await p.inputValue('#progress'), '20');
    await click('[data-ring="1"]');
    await click('[data-bin="3"]');
    await click('#nextRay');
    await click('#sync');
    assert.equal(await inner.locator('#nm').textContent(), '#1115');
    await inner.locator('#right').click();
    const id = await inner.locator('#nm').textContent();
    await mode('photon');
    assert((await txt('#tag')).includes(id));
    await click('[data-option=others]');
    await click('#expand');
    await p.keyboard.press('Escape');
    assert(!(await p.locator('body.full').count()));
    await mode('lab');
    await inner.locator('#stage-4').click();
    await inner.locator('[data-view=pls]').click();
    await inner.locator('#derivation').click();
    await inner.locator('#dismiss').click();
    await mode('density');
    await click('[data-ring="0"]');
    await click('[data-bin="4"]');
    await shot('density');
    const rect = await p.locator('#view').boundingBox();
    for (const u of [0.5, 0.53, 0.47, 0.59, 0.39]) {
      await p.mouse.click(rect.x + u * rect.width, rect.y + 0.46 * rect.height);
      if ((await txt('#cell')).includes('体素中心')) break;
    }
    assert((await txt('#cell')).includes('体素中心'));
    const slider = await p.locator('[data-option=threshold]').boundingBox();
    await p.mouse.move(slider.x + 6, slider.y + slider.height / 2);
    await p.mouse.down();
    await p.mouse.move(slider.x + 0.32 * slider.width, slider.y + slider.height / 2, { steps: 8 });
    await p.mouse.up();
    assert(+(await p.inputValue('[data-option=threshold]')) > 23);
    await set('[data-option=threshold]', 100);
    assert((await txt('#tag')).includes('1 个可见'));

    await set('[data-option=threshold]', 12);
    await click('[data-option=slice]');
    await set('[data-option=depth]', 2.25);
    await shot('slice');
    await set('[data-option=threshold]', 0);
    await click('[data-option=slice]');
    for (let i = 0; i < 2; i++) {
      await click('[data-ring="' + i + '"]');
      for (let j = 0; j < 6; j++) {
        await click('[data-bin="' + j + '"]');
        assert((await txt('#tag')).includes(500 + 100 * j + ' nm'));
      }
    }
    await mode('photon');
    await click('[data-option=others]');
    await click('[data-bin="4"]');
    await click('[data-ring="0"]');
    const issues = [];
    for (const [width, height] of [
      [1440, 940],
      [1280, 768],
      [1024, 768],
      [768, 1024],
      [390, 844],
      [320, 720],
    ]) {
      await p.setViewportSize({ width, height });
      for (const k of ['rig', 'section', 'density', 'photon']) {
        await mode(k);
        await p.waitForTimeout(75);
        const bad = await p.evaluate(() => {
          const bad = [];
          for (const el of document.querySelectorAll(
            'body,.board,.top,aside,.stage,.intro,.lower,#transport,.floor,#waveList'
          ))
            if (el.scrollWidth > el.clientWidth + 2)
              bad.push([el.id || el.className, el.clientWidth, el.scrollWidth]);
          if (/NaN|undefined|Infinity/.test(document.body.innerText)) bad.push('numeric');
          return bad;
        });
        if (bad.length) issues.push({ width, k, bad });
      }
      if (width === 390) await shot('phone');
    }
    console.log('layout', JSON.stringify(issues));
    assert.deepEqual(issues, []);
    assert.deepEqual(errors, []);
    const q = await b.newPage();
    await q.addInitScript(() => {
      const get = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (k, ...args) {
        return k === 'webgl2' ? null : get.call(this, k, ...args);
      };
    });
    await q.goto(file);
    await q.waitForSelector('#fallback', { timeout: 5000 });
    await q.click('#fallback2d');
    await q
      .frameLocator('#lab')
      .locator('[data-view=signal][aria-pressed=true]')
      .waitFor({ timeout: 5000 });
    console.log(
      'PASS. Rigs, optics, trajectories, maps, 3D to 2D roundtrip, previous labs, offline fallback.'
    );
  } finally {
    await b.close();
  }
})();
