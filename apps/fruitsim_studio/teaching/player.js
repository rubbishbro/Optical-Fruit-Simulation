const state = {
  scene: fromHash(),
  sample: 0,
  wave: 34,
  time: 0,
  playing: false,
  sorted: false,
  sortPosition: 0,
  family: true,
};
const segment = 5;
const names = () =>
  course() ? course().steps.map((s) => s[0]) : state.scene === 'snv' ? snvSteps : carsSteps;
const duration = () => names().length * segment;
const phaseIndex = () => Math.min(names().length - 1, Math.floor(state.time / segment));
const timestamp = (v) => '0:' + String(Math.floor(v)).padStart(2, '0');
const fill = (el) => el.style.setProperty('--fill', (100 * el.value) / Math.max(1, el.max) + '%');
const progress = { snv: 0, cars: 0 };
let hitMap = null,
  shown = -1,
  frame = 0,
  last = 0;
function invalidate() {
  shown = -1;
}
function draw() {
  const i = phaseIndex(),
    t = clip(state.time / segment - i);
  const changed = shown !== i;
  if (changed) {
    if (course()) describe(i);
    else lesson(i);
    shown = i;
  }
  if (course()) paint(i, t);
  else if (state.scene === 'snv') {
    snvChart(i, t);
    if (changed) miniatures(i);
  } else {
    carsChart(i, t);
    errors(i, t);
  }
  $('time').value = state.time;
  fill($('time'));
  $('clock').textContent = timestamp(state.time) + ' / ' + timestamp(duration());
  $('prev').disabled = i === 0;
  $('next').disabled = i === names().length - 1 && t > 0.98;
  const key = state.playing ? 'pause' : state.time >= duration() ? 'again' : 'play';
  if ($('play').dataset.status !== key) {
    const d = key === 'pause' ? 'M7 5h3v14H7zM14 5h3v14h-3z' : 'M6 4l13 8-13 8Z';
    $('play').dataset.status = key;
    $('play').innerHTML =
      '<svg viewBox="0 0 24 24"><path fill="currentColor" d="' +
      d +
      '"/></svg>' +
      (key === 'pause' ? '暂停' : key === 'again' ? '重播' : '播放');
  }
}
function pause() {
  cancelAnimationFrame(frame);
  state.playing = false;
  draw();
}
function tick(now) {
  if (!state.playing) return;
  const prev = phaseIndex(),
    dt = Math.max(0, now - last) / 1000;
  last = now;
  state.time = Math.min(duration(), state.time + dt * Number($('speed').value));
  if ($('autoStop').checked && prev !== phaseIndex()) {
    state.time = (prev + 1) * segment - 0.01;
    pause();
    return;
  }
  if (state.time >= duration()) {
    pause();
    return;
  }
  draw();
  frame = requestAnimationFrame(tick);
}
function play() {
  if (state.time >= duration()) state.time = 0;
  else if (state.time % segment > segment - 0.025)
    state.time = Math.min(duration(), (phaseIndex() + 1) * segment);
  state.playing = true;
  last = performance.now();
  cancelAnimationFrame(frame);
  draw();
  frame = requestAnimationFrame(tick);
}
function toggle() {
  if (state.playing) pause();
  else play();
}
function jump(j) {
  j = clip(j, 0, names().length - 1);
  state.time = (j + 1) * segment - (j === names().length - 1 ? 0 : 0.01);
  pause();
}
function setSample(n) {
  if (course()) return chooseSample(n);
  state.sample = clip(n, 0, D.ids.length - 1);
  $('sample').value = state.sample;
  invalidate();
  draw();
}
function chooseWave(n) {
  if (course()) return selectProbe(n);
  state.wave = clip(Math.round(n), 0, 50);
  probe();
  if (state.scene === 'snv') miniatures(phaseIndex());
  draw();
}
function selectScene(scene) {
  if (scene === state.scene) return;
  if (!canVisit(scene)) return;
  pause();
  progress[state.scene] = state.time;
  state.scene = scene;
  window.projection?.onScene?.(scene);
  state.time = progress[scene] || 0;
  openCourse();
  draw();
}
function expand() {
  const on = document.body.classList.toggle('big');
  for (const el of document.querySelectorAll('header,.head,aside,.lower')) el.inert = on;
  $('expand').title = on ? '退出大图' : '放大演示';
  $('expand').setAttribute('aria-label', $('expand').title);
  $('expand')
    .querySelector('path')
    .setAttribute(
      'd',
      on ? 'M9 3v6H3M21 9h-6V3M15 21v-6h6M3 15h6v6' : 'M3 9V3h6M15 3h6v6M21 15v6h-6M9 21H3v-6'
    );
  invalidate();
  draw();
}
$('sample').innerHTML = D.ids.map((v, i) => '<option value="' + i + '">' + v + '</option>').join('');
$('sample').onchange = (e) => setSample(+e.target.value);
$('prevS').onclick = () => setSample(+$('sample').value - 1);
$('nextS').onclick = () => setSample(+$('sample').value + 1);
$('left').onclick = () => chooseWave(+$('wave').value - 1);
$('right').onclick = () => chooseWave(+$('wave').value + 1);
$('wave').oninput = (e) => chooseWave(+e.target.value);
$('time').oninput = (e) => {
  state.time = +e.target.value;
  pause();
};
$('play').onclick = toggle;
$('replay').onclick = () => {
  state.time = 0;
  play();
};
$('prev').onclick = () => jump(phaseIndex() - 1);
$('next').onclick = () => jump(phaseIndex() + 1);
let reorderFrame = 0;
$('mode').onclick = () => {
  if (course()) return course().mode[1]();
  if (state.scene === 'snv') {
    state.family = !state.family;
    invalidate();
    draw();
    return;
  }
  cancelAnimationFrame(reorderFrame);
  const from = state.sortPosition,
    start = performance.now();
  state.sorted = !state.sorted;
  invalidate();
  const move = (now) => {
    const t = clip((now - start) / 650);
    state.sortPosition = lerp(from, Number(state.sorted), ease(t));
    draw();
    if (t < 1) reorderFrame = requestAnimationFrame(move);
  };
  reorderFrame = requestAnimationFrame(move);
};
$('expand').onclick = expand;
$('list').onclick = more;
$('export').onclick = exportCSV;
$('info').onclick = about;
$('dismiss').onclick = () => $('modal').close();
document.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const d = b.dataset;
  if (d.index != null) jump(+d.index);
  if (d.jump != null) {
    $('modal').close();
    jump(+d.jump);
  }
  if (d.w != null) {
    $('modal').close();
    jump(6);
    chooseWave(+d.w);
  }
});
function pick(e) {
  if (course()) return pickLesson(e);
  const { left, width } = e.target.getBoundingClientRect(),
    x = e.clientX - left;
  if (e.target.id === 'plot') {
    const idx = clip(Math.floor(((x - hitMap.L) * 51) / (hitMap.R - hitMap.L)), 0, 50);
    if (hitMap.locations) {
      const pts = hitMap.locations;
      chooseWave(pts.reduce((a, pos, k) => (Math.abs(pos - x) < Math.abs(pts[a] - x) ? k : a), 0));
    } else chooseWave(idx);
  } else if (e.target.id === 'errorPlot') {
    const k = width < 350 ? (x - 10) / (width - 23) : (x - 46) / (width - 67);
    jump(Math.round(k * 5));
  } else if (e.target.dataset.mini != null) chooseWave((50 * (x - 5)) / (width - 10));
}
document.addEventListener('pointerdown', (e) => {
  if (e.target.tagName === 'CANVAS') {
    e.target.setPointerCapture(e.pointerId);
    pick(e);
  }
});
document.addEventListener('pointermove', (e) => {
  if (e.target.tagName === 'CANVAS' && e.target.hasPointerCapture(e.pointerId)) pick(e);
});
window.addEventListener('keydown', (e) => {
  if ($('modal').open || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'Escape' && document.body.classList.contains('big')) {
    expand();
    return;
  }
  if (e.target.matches('input,select') || e.target.closest('#lessonNav')) return;
  if (e.code === 'Space' && !e.target.matches('button:not(#play)')) {
    e.preventDefault();
    toggle();
  }
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    e.preventDefault();
    jump(phaseIndex() + (e.key === 'ArrowLeft' ? -1 : 1));
  }
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && state.playing) pause();
});
window.addEventListener('hashchange', () => selectScene(fromHash()));
new ResizeObserver(() => {
  invalidate();
  draw();
}).observe(document.querySelector('.layout'));
window.addEventListener('resize', () => {
  invalidate();
  draw();
});
openCourse();
draw();
