const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');

function launchBrowser() {
  return chromium.launch({
    executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome',
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
  });
}

async function withRunPage(test) {
  const server = spawn('python3', [
    '../../scripts/serve_webgl_demo.py',
    '--root',
    'static',
    '--runs-root',
    'runs',
    '--port',
    '18763',
  ]);
  server.stderr.pipe(process.stderr);
  let b;
  try {
    await new Promise((res, rej) => {
      server.stdout.once('data', res);
      server.once('error', rej);
      server.once('exit', () => rej(Error('server failed')));
    });
    b = await launchBrowser();
    const p = await b.newPage({ viewport: { width: 1366, height: 900 } }),
      errors = [];
    p.setDefaultTimeout(8000);
    p.on('pageerror', (e) => {
      errors.push(e.message);
      console.log(e.stack.slice(0, 620));
    });
    const click = (s) => p.click(s),
      mode = (k) => click('nav [data-mode=' + k + ']'),
      text = (s) => p.innerText(s);
    await p.goto('http://127.0.0.1:18763/');
    const submit = async (id) => {
      await p.fill('#runId', id);
      await click('#requestRun button');
    };
    const run = async (id) => {
      await click('#openRun');
      await submit(id);
      await p.waitForSelector('#runs', { state: 'hidden' });
    };
    await test({ p, click, mode, text, submit, run });
    assert.deepEqual(errors, []);
  } finally {
    server.kill();
    await b?.close();
  }
}

module.exports = { launchBrowser, withRunPage };
