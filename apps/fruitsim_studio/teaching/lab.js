// Scene factories are pure snapshots of the selected row, probe and optional mode.
const factories = {},
  prefs = {
    derivative: false,
    pc: 0,
    lv: 0,
    ring: 0,
    bin: 4,
    ray: 0,
    axis: 0,
    flow: 4,
    tree: 0,
    support: 0,
    metric: 4,
  };
let sheet = null,
  targets = {};
const course = () => sheet;
const total = (a) => a.reduce((u, v) => u + v, 0),
  mean = (a) => total(a) / a.length;
const running = (a, b = 0) => a.map((x) => (b += x));
const ids = (n) => Array.from({ length: n }, (_, i) => i);
const short = (v, d = 4) => fmt(v, d),
  pct = (v) => fmt(100 * v, 2) + '%';
const mt = (v) => '<mtext>' + v + '</mtext>',
  frac = (a, b) => ratio(mt(a), mt(b));

const tex = (s) => (s.startsWith('<') ? s : mt(s));
const valEq = (a, b) => tex(a) + approx + tint(mt(b));
const waves = ['波长探针', D.wave.map((w) => w + ' nm'), () => state.wave, (k) => (state.wave = k)];
const flowKeys = Object.keys(D.flows);

const splitName = (n) => (n < 80 ? '校准集' : '留出集');
function makeSheet() {
  const fn = factories[state.scene];
  sheet = fn ? fn(state.sample, state.wave) : null;
}
function refresh() {
  makeSheet();
  invalidate();
  draw();
}
function openCourse() {
  const key = state.scene;
  trialControls();
  if (key === 'pls' && !D.chosen.includes(state.wave)) {
    state.wave = D.chosen.reduce((a, b) =>
      Math.abs(a - state.wave) <= Math.abs(b - state.wave) ? a : b
    );
  }
  if (isBlind()) state.sample = 0;
  else if (['metrics', 'compare'].includes(key) && state.sample < 80) state.sample = 80;
  makeSheet();
  const sensor = key === 'signal',
    hold = !isBlind() && ['metrics', 'compare'].includes(key);
  courseNav.sync(key);
  document.body.classList.toggle('extended', !!sheet);
  document.body.classList.toggle('cars', key === 'cars');
  $('sLabel').textContent = sensor ? '光环半径' : '样本';
  $('sample').innerHTML = (sensor ? D.rings.map((r) => r.radius + ' mm') : D.ids)
    .map((v, i) => (hold && i < 80 ? '' : '<option value="' + i + '">' + v + '</option>'))
    .join('');
  $('sample').value = sensor ? prefs.ring : state.sample;
  $('probeTitle').textContent = '波长探针';
  $('wave').max = 50;
  $('plot').setAttribute('aria-label', titleOf().title + '动态图');
  $('left').setAttribute('aria-label', '上一个探针值');
  $('right').setAttribute('aria-label', '下一个探针值');
  $('wave').setAttribute('aria-label', '探针');
  if (!sheet) {
    setupScene();
    return;
  }
  $('title').textContent = titleOf().title;
  $('badge').textContent = titleOf().badge;
  $('choose').hidden = true;
  $('samples').hidden = isBlind();
  $('time').max = duration();
  $('chapters').innerHTML = names()
    .map((s, i) => '<button data-index="' + i + '"><b>0' + (i + 1) + '</b>' + s + '</button>')
    .join('');
  $('extra').innerHTML = '<canvas id="miniPlot" aria-label="联动读数图"></canvas>';
  invalidate();
}
function chooseSample(n) {
  const s = $('sample');
  n = clip(n, +s.options[0].value, +s.options[s.length - 1].value);
  if (state.scene === 'signal') {
    prefs.bin = Probe.binFor(D.rings[n], D.rings[prefs.ring].spectra[prefs.bin].wavelength_nm);
    prefs.ring = n;
    prefs.ray = 0;
  } else state.sample = n;
  s.value = n;
  refresh();
}
function selectProbe(k) {
  const [, values, , set] = sheet.probe;
  set(clip(Math.round(k), 0, values.length - 1));
  refresh();
}
function sizeMath() {
  for (const m of document.querySelectorAll(
    '.extended #formula math,.extended #general math,.extended #worked math,dialog[open] .notation math'
  )) {
    m.style.fontSize = '';
    const available = m.parentElement.clientWidth - 14;
    if (!available || available < 0) continue;
    const base = parseFloat(getComputedStyle(m).fontSize);
    m.style.width = 'max-content';
    m.style.maxWidth = 'none';
    m.style.marginInline = 'auto';
    const width = m.getBoundingClientRect().width;
    if (width > available) m.style.fontSize = (base * (available - 2)) / width + 'px';
  }
}
function describe(i) {
  const s = sheet,
    [name, title, story, rule, worked, caption] = s.steps[i],
    n = state.sample;
  const [label, options, get] = s.probe,
    k = get();
  const put = (id, str) => ($(id).textContent = str);
  put('number', '步骤 0' + (i + 1) + ' / 0' + s.steps.length);
  put('part', s.part || splitName(n) + '样本');
  put('phase', title);
  put('story', story);
  put('context', s.context);
  put('yTitle', typeof s.axis === 'function' ? s.axis(i) : s.axis);
  put('hint', s.hint);
  put('lowerTitle', s.lower);
  put('lowerNote', s.note);
  $('mode').hidden = !s.mode;
  $('mode').setAttribute('aria-pressed', !!s.mode?.[2]);
  put('mode', s.mode?.[0] || '');
  $('legend').innerHTML = (typeof s.legend === 'function' ? s.legend(i) : s.legend)
    .map((a) => legend(...a))
    .join('');
  $('general').innerHTML = math(tex(rule));
  $('worked').innerHTML = math(worked);
  $('formula').innerHTML = card(tex(s.rule), caption || s.caption);
  $('stats').innerHTML = s.stats.map((a) => stat(...a)).join('');
  $('numbers').innerHTML = s.rows.map((a) => item(...a)).join('');
  $('derivation').title = '展开分步计算和数据说明';
  put('probeTitle', label);
  put('nm', options[k]);
  $('wave').max = options.length - 1;
  $('wave').value = k;
  fill($('wave'));
  $('wave').setAttribute('aria-label', label);
  $('wave').setAttribute('aria-valuetext', options[k]);
  $('left').disabled = k === 0;
  $('right').disabled = k === options.length - 1;
  $('prevS').disabled = $('sample').selectedIndex === 0;
  $('nextS').disabled = $('sample').selectedIndex === $('sample').length - 1;
  [...$('chapters').children].forEach((b, j) => b.setAttribute('aria-current', j === i));
  sizeMath();
}
function proof() {
  const s = sheet;
  let html =
    '<p>' +
    s.context +
    '　·　' +
    $('sample').selectedOptions[0].textContent +
    '　·　' +
    $('nm').textContent +
    '</p>';
  html += s.steps
    .map(([name, title, story, rule, worked, caption], i) =>
      derivationBlock(
        i + 1 + '　' + title,
        tex(rule),
        story + (caption ? ' ' + caption : ''),
        i === phaseIndex(),
        math(worked)
      )
    )
    .join('');
  html += '<h3>计算说明</h3><p>' + s.detail + ' 代入值经过舍入。</p>' + (s.table || '');
  showModal(titleOf().title + ' · 公式推导', html);
  sizeMath();
}
function paint(i, t) {
  targets = {};
  const preview = state.time === 0 && !state.playing;
  sheet.draw(
    paper($('plot')),
    i,
    state.scene === 'signal' && i === 1 ? t : preview ? 1 : ramp(t, 0.03, 0.89)
  );
  if (!document.body.classList.contains('big')) sheet.mini(paper($('miniPlot')), i, t);
}
function pickLesson(e) {
  const r = e.target.getBoundingClientRect();
  targets[e.target.id]?.(e.clientX - r.left, e.clientY - r.top);
}
function table(head, rows) {
  return (
    '<table><thead><tr>' +
    head.map((x) => '<th>' + x + '</th>').join('') +
    '</tr></thead><tbody>' +
    rows.map((r) => '<tr>' + r.map((v) => '<td>' + v + '</td>').join('') + '</tr>').join('') +
    '</tbody></table>'
  );
}
