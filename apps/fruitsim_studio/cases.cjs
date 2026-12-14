const { launchBrowser } = require('./browser-support.cjs'),
  assert = require('node:assert/strict'),
  fs = require('node:fs');
(async () => {
  const { examples } = await import('./test.mjs');
  const b = await launchBrowser();
  try {
    const p = await b.newPage({ viewport: { width: 1366, height: 900 } }),
      errors = [];
    p.setDefaultTimeout(8000);
    p.on('pageerror', (err) => {
      errors.push(err.message);
      console.log(err.message.slice(0, 150));
    });
    const html = fs.readFileSync('Fruitsim-Studio.html', 'utf8');
    const wait = async () => p.waitForSelector('#view[data-ready=true]', { state: 'attached' });
    const click = (s) => p.locator(s).click(),
      mode = (k) => click('nav [data-mode=' + k + ']');
    const inner = p.frameLocator('#lab');
    await p.goto('file://' + require('path').resolve('Fruitsim-Studio.html') + '#photon');
    await wait();
    await click('[data-bin="0"]');
    await p.locator('#progress').evaluate((el) => {
      el.value = 15;
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    assert.match(await p.innerText('#event'), /果肉/);
    await p.screenshot({ path: 'event15.png' });
    await click('#sync');
    await inner.locator('[data-view=signal][aria-pressed=true]').waitFor();
    await mode('photon');
    assert.equal(await p.inputValue('#progress'), '15');
    const data = JSON.parse(fs.readFileSync('inputs/ml.json'));
    await p.route('http://localhost/**', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: html.replace(
          /(<script id="source" type="application\/json">)[\s\S]*?(<\/script>)/,
          (_, a, b) => a + JSON.stringify(data).replaceAll('<', '\\u003c') + b
        ),
      })
    );
    for (const [name, r] of Object.entries(examples)) {
      data.rings = [r];
      await p.goto('http://localhost/' + name + '#photon');
      await wait();
      assert.equal(await p.locator('#transport').isVisible(), name === 'cap');
      if (name === 'cap') {
        assert.match(await p.innerText('#setup'), /抽样 4 \/ 45/);
        await p.screenshot({ path: 'sampled.png' });
      } else if (name === 'mirror') assert.match(await p.innerText('#event'), /镜面/);
      else assert(await p.isVisible('#empty'));
      await mode('density');
      assert.equal(await p.isVisible('#empty'), name !== 'cap');
      await mode('lab');
      await inner.locator('#stage-0').click();
      await inner.locator('[data-index="4"]').click();
      const text = await inner.locator('body').innerText();
      assert(!/undefined|NaN|Infinity/.test(text), text.slice(0, 150));
      if (name === 'cap') assert.match(text, /2.677913/);
      await mode('section');
      assert(!/undefined|NaN|Infinity/.test(await p.innerText('body')));
      console.log('PASS', name);
    }
    assert.deepEqual(errors, []);
  } finally {
    await b.close();
  }
})();
