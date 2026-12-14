const fs = require('fs'),
  esbuild = require('esbuild');
esbuild.buildSync({
  entryPoints: ['viewer/scene.js'],
  bundle: true,
  format: 'iife',
  globalName: 'Lab3D',
  outfile: 'viewer.js',
  loader: { '.glb': 'binary' },
  minify: true,
  legalComments: 'inline',
});
const read = (f) => fs.readFileSync(f, 'utf8');
const data = read('data.json').replaceAll('<', '\\u003c');
const probe = esbuild.buildSync({
  entryPoints: ['viewer/selection.mjs'],
  format: 'iife',
  globalName: 'Probe',
  bundle: true,
  write: false,
}).outputFiles[0].text;
const scripts = [
  'charts',
  'lesson',
  'formula',
  'lab',
  'plots',
  'spectra',
  'models',
  'evaluation',
  'sensor',
  'trial',
  'navigation',
  'player',
].map((k) => read('teaching/' + k + '.js'));
const template = read('teaching/index.tpl')
  .replace('@STYLE@', () => read('teaching/style.css') + '\n' + read('teaching/navigation.css'))
  .replace('@SCRIPTS@', () => [probe, ...scripts, read('bridge.js')].join('\n'));
const app = esbuild.buildSync({
  entryPoints: ['viewer/controller.js'],
  bundle: true,
  format: 'iife',
  write: false,
  define: {
    LAB_TEMPLATE: JSON.stringify(template),
    RUN_API_ENABLED: JSON.stringify(!process.argv.includes('--static')),
  },
}).outputFiles[0].text;
const license = read('node_modules/three/LICENSE');
const inserts = {
  CSS: read('studio.css'),
  DATA: data,
  APP: app,
  VIEWER: '/*' + license + '*/' + read('viewer.js'),
};
const output = read('studio.html').replace(/@([A-Z]+)@/g, (_, key) => inserts[key]);
fs.writeFileSync('Fruitsim-Studio.html', output);
console.log('Standalone', Buffer.byteLength(output));
fs.mkdirSync('static', { recursive: true });
fs.writeFileSync('static/index.html', output);
