const { launchBrowser } = require('./browser-support.cjs'),
  assert = require('node:assert/strict'),
  path = require('path');
(async () => {
  const b = await launchBrowser();
  try {
    const p = await b.newPage({
        viewport: { width: 820, height: 1050 },
        hasTouch: true,
        isMobile: true,
      }),
      errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    const start = Date.now();
    await p.goto('file://' + path.resolve('Fruitsim-Studio.html') + '#photon');
    await p.waitForSelector('[data-ready=true]');
    const load = Date.now() - start;
    const tap = (s) => p.locator(s).tap();
    await tap('#nextRay');
    await tap('#back');
    await tap('#forward');
    const box = await p.locator('#view').boundingBox();
    const session = await p.context().newCDPSession(p);
    const touch = async (type, dx) =>
      session.send('Input.dispatchTouchEvent', {
        type,
        touchPoints:
          dx == null ? [] : [{ x: box.x + box.width * 0.4 + dx, y: box.y + box.height * 0.45 }],
      });
    const before = await p.locator('#view').screenshot();
    await touch('touchStart', 0);
    for (let i = 1; i < 9; i++) await touch('touchMove', i * 12);
    await touch('touchEnd');
    await p.waitForTimeout(500);
    const after = await p.locator('#view').screenshot();
    assert(!before.equals(after));
    await p.selectOption('#speed', '2');
    for (let i = 0; i < 6; i++) {
      await p.click('#play');
      await p.waitForFunction(
        () => document.querySelector('#play').textContent.includes('重播'),
        null,
        { timeout: 14000 }
      );
      await tap(i % 2 ? '#nextRay' : '#prevRay');
    }
    await tap('nav [data-mode=density]');
    await tap('[data-option=slice]');
    assert.equal(await p.locator('#fallback').isVisible(), false);
    assert.deepEqual(errors, []);
    console.log(
      'PASS simulated tablet, touch orbit, 6 full playbacks at 2x, density and slice; ready ms',
      load,
      'total ms',
      Date.now() - start
    );
  } finally {
    await b.close();
  }
})();
