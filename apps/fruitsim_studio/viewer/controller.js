import { attachRuns } from './run-ui.js';
import { selection, identity, snapshot, resolve } from './selection.mjs';
import { mapPaths } from './analysis.js';
import { createPanels } from './panels.js';
import { createPlots } from './plots.js';
import { $, tell, html, rows, round, pc } from './ui.js';
import { explainSource } from './source.js';
const db = JSON.parse($('source').textContent);
const modes = ['rig', 'section', 'photon', 'density', 'lab'];
const model = selection(db);
const { s, run, ray, wave, radius, last, ring } = model;
Object.assign(s, {
  mode: 'rig',
  offset: 0,
  guides: true,
  part: 'apple',
  close: false,
  others: false,
  slice: false,
  depth: 1.25,
  threshold: 0,
});
let viewer,
  playing = false,
  startAt = 0,
  frame,
  depthMap,
  cacheKey = '',
  initLab = false;
function currentMap() {
  const key = identity(ring()) + ':' + wave();
  if (cacheKey !== key) {
    depthMap = mapPaths(run().rays);
    cacheKey = key;
  }
  return depthMap;
}
function options() {
  return {
    ...s,
    rays: run().rays,
    ray: ray(),
    radius: radius(),
    map: s.mode === 'density' ? currentMap() : null,
  };
}
const { showPanels, drawEvent, visibleCells, voxelSummary, voxelTag } = createPanels(
  model,
  currentMap,
  () => playing
);
const { spectrum, annotations, nearest } = createPlots(model, () => viewer);
function explain() {
  pause();
  explainSource(model);
}
function pause() {
  cancelAnimationFrame(frame);
  playing = false;
  if (s.mode === 'photon') drawEvent();
}
function seek(i) {
  s.index = Math.max(0, Math.min(last(), i));
  viewer?.move(s.index);
  drawEvent();
}
function togglePlay() {
  if (!last()) return;
  if (playing) return pause();
  if (s.index === last()) seek(0);
  playing = true;
  let cursor = s.index;
  startAt = performance.now();
  function step(now) {
    if (!playing) return;
    cursor += ((now - startAt) * Number($('speed').value) * last()) / 8500;
    startAt = now;
    const j = Math.floor(cursor);
    if (j !== s.index) seek(j);
    if (s.index >= last()) pause();
    else frame = requestAnimationFrame(step);
  }
  frame = requestAnimationFrame(step);
  drawEvent();
}
function update(home = true) {
  if (s.mode === 'lab') return;
  $('stage').dataset.mode = s.mode;
  showPanels();
  viewer?.configure($('empty').hidden ? s.mode : 'rig', options(), home);
  spectrum();
}
let pending;
function showLessonLink(scene) {
  if (s.mode === 'lab') history.replaceState(null, '', '#lab/' + scene);
}
function syncToLab(signal, lesson) {
  const frame = $('lab');
  pending = [snapshot(db.rings, s, s.index), signal, db.rings, lesson];
  if (!initLab) {
    initLab = true;
    frame.onload = () => {
      const bridge = frame.contentWindow.projection;
      bridge.onScene = showLessonLink;
      bridge.open(...pending);
    };
    frame.srcdoc = LAB_TEMPLATE.replace('@' + 'DATA@', () =>
      JSON.stringify(db).replaceAll('<', '\\u003c')
    );
  } else frame.contentWindow.projection?.open(...pending);
}
function tab(key, signal = false) {
  const lesson = key.startsWith('lab/') ? key.slice(4) : '';
  if (lesson) key = 'lab';
  if (!modes.includes(key)) key = 'rig';
  pause();
  document.body.classList.remove('full');
  const wasLab = s.mode === 'lab',
    isLab = key === 'lab';
  if (wasLab && $('lab').contentWindow.projection) {
    const probe = $('lab').contentWindow.projection.read();
    const next = resolve(db.rings, probe);
    if (next) Object.assign(s, next);
  }
  s.mode = key;
  $('desk').hidden = isLab;
  $('lab').hidden = !isLab;
  for (const b of document.querySelectorAll('nav [data-mode]'))
    b.setAttribute('aria-pressed', b.dataset.mode === key);
  history.replaceState(null, '', '#' + key);

  if (isLab) {
    syncToLab(signal, lesson);
    return;
  }
  viewer?.resize();
  update();
}
function changeRun(prop, value) {
  if (s[prop] === value) return;
  pause();
  model.choose(prop, value);
  update();
}
function selectPart(key) {
  s.part = key;
  for (const b of document.querySelectorAll('[data-part]'))
    b.classList.toggle('select', b.dataset.part === key);
  showPanels();
}
function expand() {
  document.body.classList.toggle('full');
  $('expand').title = document.body.classList.contains('full') ? '退出大图' : '放大视图';
  requestAnimationFrame(() => {
    viewer?.resize();
    viewer?.reset();
  });
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const d = b.dataset;
  if (d.mode) return tab(d.mode);
  if (d.part) return selectPart(d.part);
  if (d.bin != null) return changeRun('bin', +d.bin);
  if (d.ring != null) return changeRun('ring', +d.ring);
  const action = {
    plus: () => viewer?.zoom(1),
    minus: () => viewer?.zoom(-1),
    reset: () => viewer?.reset(),
    focus: () => viewer?.focus(s.part),
    expand,
    go: () => tab('section'),
    fallback2d: () => tab('lab', true),
    sync: () => tab('lab', true),
    help: explain,
    explain,
    dismiss: () => $('dialog').close(),
    nextRay: () => changeRun('ray', s.ray + 1),
    prevRay: () => changeRun('ray', s.ray - 1),
    play: togglePlay,
    back: () => {
      pause();
      seek(s.index - 1);
    },
    forward: () => {
      pause();
      seek(s.index + 1);
    },
  };
  action[b.id]?.();
});
document.addEventListener('input', (e) => {
  const a = e.target,
    k = a.dataset.option;
  if (a.id === 'progress') {
    const i = +a.value;
    pause();
    seek(i);
  }
  if (a.id === 'ray') changeRun('ray', +a.value);
  if (!k) return;
  if (a.type === 'checkbox') {
    s[k] = a.checked;
    update(k === 'slice' || k === 'close');
    return;
  }
  s[k] = +a.value;

  viewer?.configure(s.mode, options(), k === 'offset' || k === 'depth');
  if (k === 'offset') tell('voffset', s.offset);
  else {
    tell('v' + k, s[k] + (k === 'depth' ? ' mm' : '%'));
    const count = visibleCells();
    html('cell', voxelSummary(count));
    $('tag').querySelector('small').outerHTML = voxelTag(count);
  }
});
$('plot').onclick = (e) => {
  changeRun('bin', nearest(e.offsetX));
};
document.addEventListener('keydown', (e) => {
  if ($('dialog').open) return;
  if (e.key === 'Escape' && document.body.classList.contains('full')) expand();
  if (s.mode === 'photon' && last() && !e.target.matches('input,select,button')) {
    if (e.code === 'Space') {
      e.preventDefault();
      togglePlay();
    }
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      pause();
      seek(s.index + (e.key === 'ArrowRight' ? 1 : -1));
    }
  }
});
window.addEventListener('hashchange', () => tab(location.hash.slice(1)));
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pause();
});
new ResizeObserver(spectrum).observe($('plot'));
new ResizeObserver(() => {
  $('lab').style.height = 'calc(100dvh - ' + document.querySelector('header').offsetHeight + 'px)';
}).observe(document.querySelector('header'));
function fallback(msg) {
  tell('reason', msg);
  $('fallback').hidden = false;
  $('view').style.visibility = 'hidden';
}
s.index = last();
tab(location.hash.slice(1) || 'rig');
Lab3D.create($('view'))
  .then((v) => {
    viewer = v;
    viewer.onDraw(annotations);
    viewer.onPick((p) => {
      if (s.mode === 'rig') selectPart(p);
      else if (s.mode === 'density') {
        html(
          'cell',
          rows([
            [
              '体素中心 (x, y, z) mm',
              [p.center[0], p.center[2], -p.center[1]].map((v) => round(v, 2)).join(', '),
            ],
            ['加权光程', round(p.value, 6) + ' mm', true],
            ['占已保存加权光程', pc(p.value / currentMap().sum, 3)],
          ])
        );
        viewer.render();
      }
    });
    $('view')
      .querySelector('canvas')
      .addEventListener('webglcontextlost', () => {
        pause();
        fallback('WebGL 上下文已丢失，可继续查看二维回放。');
      });
    update();
    $('view').dataset.ready = 'true';
    $('view').dataset.error = String(v.boundsError);
  })
  .catch((e) => {
    console.error(e);
    fallback('请使用支持 WebGL 2 的浏览器。二维回放仍可用。');
  });

attachRuns(
  model,
  (rings, nm, tracesOnly = false) => {
    pause();
    const inLab = s.mode === 'lab';
    if (inLab && !tracesOnly) $('lab').contentWindow.projection?.read();
    model.reset(rings, nm);
    if (initLab) syncToLab(false);
    if (tracesOnly) {
      update();
      return;
    }
    s.mode = 'section';
    tab('section');
  },
  pause
);
