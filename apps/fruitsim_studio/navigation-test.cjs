const { launchBrowser } = require('./browser-support.cjs'),
  assert = require('node:assert/strict'),
  path = require('path');
(async () => {
  const b = await launchBrowser();
  try {
    const p = await b.newPage({ viewport: { width: 1440, height: 900 } }),
      errors = [];
    p.setDefaultTimeout(5000);
    p.on('pageerror', (e) => {
      console.log(e.message.slice(0, 160));
      errors.push(e.message);
    });
    const url = require('node:url').pathToFileURL(path.resolve('Fruitsim-Studio.html')).href;
    await p.goto(url + '#lab/snv');
    const f = p.frameLocator('#lab'),
      el = (s) => f.locator(s),
      click = (s) => el(s).click();
    const stage = (i) => '[data-stage="' + i + '"]',
      lesson = (k) => '[data-view=' + k + ']';
    const active = async (k) => assert.equal(await el(lesson(k)).getAttribute('aria-pressed'), 'true');
    const snap = async (n) => {
      await p.mouse.move(0, 0);
      await p.screenshot({ path: n + '.png' });
    };
    await el(lesson('snv') + '[aria-pressed=true]').waitFor();
    assert.equal(
      await p.locator('.repo').getAttribute('href'),
      'https://github.com/rubbishbro/Optical-Fruit-Simulation'
    );
    await click(lesson('sg'));
    assert.equal(p.url(), url + '#lab/sg');
    await click(stage(3));
    await click(lesson('pca'));
    await active('pca');
    await snap('nav-desktop');
    assert.equal(await el('.stageButton').count(), 6);
    assert.equal(await el('[data-view]').count(), 13);
    await click(stage(4));
    await active('pca');
    await el(stage(4)).press('ArrowDown');
    assert(await el(lesson('pls')).evaluate((e) => e === document.activeElement));
    await p.keyboard.press('End');
    await p.keyboard.press('Enter');
    await active('rf');
    assert(await el(lesson('rf')).evaluate((e) => e === document.activeElement));
    await click(stage(0));
    await active('signal');
    await click(stage(1));
    await active('raw');
    await click(stage(3));
    await click(lesson('pca'));
    for (const width of [1024, 901, 900, 768, 390, 320]) {
      await p.setViewportSize({ width, height: 840 });
      const compact = width <= 900;
      assert.equal(await el('#courses').isVisible(), compact);
      if (compact) await click('#courses');
      assert.equal(await el('.lessonList:visible').count(), 1);
      assert(await el('#coursePanel').evaluate((e) => e.scrollWidth <= e.clientWidth + 1));
      if (width === 390) await snap('nav-mobile');
      if (width === 900) await snap('nav-tablet');
      if (compact) {
        await p.keyboard.press('Escape');
        assert(!(await el('#coursePanel').isVisible()));
      }
    }
    await click('#courses');
    await click(stage(4));
    await click(lesson('svr'));
    await active('svr');
    await click('#courses');
    await click(stage(5));
    await click(lesson('compare'));
    await active('compare');
    await p.goto(url + '#lab/metrics');
    await p.waitForURL(url + '#lab/compare');
    await active('compare');
    await click('#courses');
    assert(await el(lesson('metrics')).isDisabled());
    assert(await el(stage(4)).isDisabled());
    await click(stage(0));
    await active('signal');
    await click('#courses');
    await click(stage(5));
    await click(lesson('compare'));
    await active('compare');
    await click('#lecture');
    await click('#courses');
    assert(await el(lesson('metrics')).isEnabled());
    await click(lesson('metrics'));
    await active('metrics');
    await click('#courses');
    await el('#info').click();
    assert(!(await el('#coursePanel').isVisible()));
    await click('#dismiss');
    await click('#courses');
    await p.click('nav [data-mode=photon]');
    await p.click('nav [data-mode=lab]');
    assert(!(await el('#coursePanel').isVisible()));
    await p.setViewportSize({ width: 1280, height: 800 });
    await active('metrics');
    assert.equal(p.url(), url + '#lab/metrics');
    await p.goto(url + '#lab/unknown');
    await p.waitForURL(url + '#lab/metrics');
    assert.deepEqual(errors, []);
    console.log(
      'PASS navigation, 6 stages, 13 lessons, keyboard, responsive panel, blind guard, outside click, iframe return'
    );
  } finally {
    await b.close();
  }
})();
