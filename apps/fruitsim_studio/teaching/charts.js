// Rendering depends only on the saved data and the time cursor. A seek is a fresh draw.
const $ = (id) => document.getElementById(id),
  clip = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t,
  ease = (x) => x * x * (3 - 2 * x);
const ramp = (t, a, b) => ease(clip((t - a) / (b - a)));
const blue = '#88c2e9',
  jade = '#65edbe',
  gold = '#ffcb76',
  burnt = '#ff9975',
  light = '#bfd6db',
  grid = '#89b8bf32';
const bodyFont = getComputedStyle(document.body).fontFamily;
const fmt = (v, n = 5) => (Math.abs(v) < 0.5 * 10 ** -n ? 0 : v).toFixed(n).replace('-', '−');
function paper(canvas) {
  const w = canvas.clientWidth,
    h = canvas.clientHeight,
    k = Math.min(2, devicePixelRatio || 1);
  const c = canvas.getContext('2d');
  if (canvas.width !== Math.round(w * k) || canvas.height !== Math.round(h * k)) {
    canvas.width = Math.round(w * k);
    canvas.height = Math.round(h * k);
  }
  c.setTransform(k, 0, 0, k, 0, 0);
  c.clearRect(0, 0, w, h);
  c.lineJoin = 'round';
  c.lineCap = 'round';
  function path(xy, color, width = 1, dash = [], fill = false) {
    if (!xy.length) return;
    c.beginPath();
    c.moveTo(...xy[0]);
    for (let j = 1; j < xy.length; j++) c.lineTo(...xy[j]);
    if (fill) {
      c.fillStyle = color;
      c.fill();
    } else {
      c.strokeStyle = color;
      c.lineWidth = width;
      c.setLineDash(dash);
      c.stroke();
      c.setLineDash([]);
    }
  }
  function line(x, y, a, b, color, width = 1, dash = []) {
    path(
      [
        [x, y],
        [a, b],
      ],
      color,
      width,
      dash
    );
  }
  function dot(x, y, r, color, outline, width = 1.5) {
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fillStyle = color;
    c.fill();
    if (outline) {
      c.strokeStyle = outline;
      c.lineWidth = width;
      c.stroke();
    }
  }
  function label(
    text,
    x,
    y,
    col = light,
    align = 'center',
    size = w < 510 ? 12.5 : 14,
    weight = 'normal'
  ) {
    c.font = weight + ' ' + size + 'px ' + bodyFont;
    c.textAlign = align;
    c.textBaseline = 'middle';
    c.fillStyle = col;
    c.fillText(text, x, y);
  }
  function box(text, x, y, fill, col = '#112c33', size = 14, low = 3) {
    c.font = 'bold ' + size + 'px ' + bodyFont;
    const bw = c.measureText(text).width + 16;
    x = clip(x, low + bw / 2, w - 3 - bw / 2);
    y = clip(y, 12, h - 12);
    c.beginPath();
    c.roundRect(x - bw / 2, y - 11, bw, 22, 5);
    c.fillStyle = fill;
    c.fill();
    label(text, x, y, col, 'center', size, 'bold');
  }
  return { c, w, h, path, line, dot, label, box };
}
function axes(p, min, max, formatter, sorted = false) {
  const { w, h, line, label } = p,
    small = w < 510;
  const L = small ? 44 : 67,
    R = w - (small ? 20 : 37),
    T = 26,
    B = h - (small ? 37 : 43);
  const x = (i) => L + ((i + 0.5) * (R - L)) / 51,
    y = (n) => B - ((B - T) * (n - min)) / (max - min);
  for (let i = 0; i <= 4; i++) {
    const n = lerp(min, max, i / 4),
      v = y(n);
    line(L, v, R, v, grid, 1, [4, 5]);
    label(formatter(n), L - 9, v, light, 'right');
  }
  const labels = sorted
    ? [0, 9, 19, 29, 39, 50]
    : small
      ? [0, 10, 20, 30, 40, 50]
      : [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50];
  for (const j of labels) {
    line(x(j), T, x(j), B, '#9fcbcd16');
    label(sorted ? j + 1 : D.wave[j], x(j), B + 19, light);
  }
  line(L, B, R, B, '#a3c4c855');
  return { x, y, L, R, T, B };
}
function snvChart(i, t) {
  const p = paper($('plot')),
    { c, w, h, path, line, label, dot, box } = p;
  const n = state.sample,
    idx = state.wave,
    mean = D.mu[n],
    scale = D.sd[n],
    row = D.x[n];
  const center = i < 2 ? 0 : i > 2 ? 1 : ramp(t, 0.19, 0.69);
  const spread = i < 4 ? 0 : i > 4 ? 1 : ramp(t, 0.26, 0.83);
  const deviation = i < 3 ? 0 : i > 3 ? 1 : ramp(t, 0.04, 0.72);
  const factor = lerp(1, 1 / scale, spread),
    offset = mean * center;
  const zoomOut = i === 2 ? ramp(t, 0, 0.21) : i > 2 ? 1 : 0;
  const zoomIn = i === 2 ? ramp(t, 0.7, 1) : i > 2 ? 1 : 0;
  let min = lerp(lerp(0.63, -0.16, zoomOut), -0.08, zoomIn),
    max = lerp(lerp(0.87, 0.88, zoomOut), 0.08, zoomIn);
  if (i >= 4) {
    const zoom = i === 4 ? ramp(t, 0, 0.25) : 1;
    min = lerp(-0.08, -2.4, zoom);
    max = -min;
  }
  const { x, y, L, R, B, T } = axes(p, min, max, (v) => fmt(v, max > 1 ? 1 : 2));
  const Y = (v) => y((v - offset) * factor),
    ax = x(idx),
    ay = Y(row[idx]),
    my = Y(mean);
  hitMap = { x, L, R, order: null };
  const points = row.map((v, j) => [x(j), Y(v)]);
  c.save();
  c.beginPath();
  c.rect(L - 3, T - 2, R - L + 6, B - T + 5);
  c.clip();
  const ghosts = state.family
    ? i === 0
      ? 1
      : i === 1
        ? 1 - ramp(t, 0, 0.45)
        : i === 5
          ? ramp(t, 0.1, 0.8)
          : 0
    : 0;
  if (ghosts) {
    c.globalAlpha = ghosts;
    for (let s = 0; s < 120; s += 5) {
      if (s === n) continue;
      path(
        (i === 5 ? D.z : D.x)[s].map((v, j) => [x(j), y(v)]),
        '#9dc8ed3e',
        1.05
      );
    }
    c.globalAlpha = 1;
  }
  const color = i >= 4 ? jade : '#73eed2';
  // Retain a faint input trace during each change of coordinate system.
  if (i === 2 && center > 0 && center < 1)
    path(
      row.map((v, j) => [x(j), y(v)]),
      '#b4cdd794',
      1.4,
      [4, 4]
    );
  if (i === 4 && spread > 0 && spread < 1)
    path(
      row.map((v, j) => [x(j), y(v - mean)]),
      '#b4cdd794',
      1.4,
      [4, 4]
    );
  if (deviation > 0) {
    const band = scale * factor * deviation,
      b0 = y(band),
      b1 = y(-band);
    c.fillStyle = '#ffd58414';
    c.fillRect(L, b0, R - L, b1 - b0);
    for (const by of [b0, b1]) line(L, by, R, by, '#ffcb76ab', 1.1, [4, 6]);
    if (i === 3 || i === 4) {
      if (i === 4) c.globalAlpha = 1 - ramp(t, 0, 0.22);
      for (let j = 0; j < 51; j++) {
        const f = i === 4 ? 1 : ramp(t, 0.05 + j * 0.009, 0.28 + j * 0.009);
        line(x(j), my, x(j), lerp(my, points[j][1], f), '#ffd58467', 1.6);
      }
      c.globalAlpha = 1;
    }
  }
  const showMean = i === 1 ? ramp(t, 0, 0.68) : i > 1 ? 1 : 0;
  if (showMean) line(L, my, lerp(L, R, showMean), my, gold, 1.5, [6, 5]);
  const grad = c.createLinearGradient(0, T, 0, B);
  grad.addColorStop(0, '#4edab42b');
  grad.addColorStop(1, '#4edab402');
  path([...points, [x(50), B], [x(0), B]], grad, 1, [], true);
  if (i === 0 && state.time > 0 && t < 0.85) {
    const f = ramp(t, 0.01, 0.84),
      xx = x(50 * f);
    path(points, '#94ffda77', 1.5);
    c.save();
    c.beginPath();
    c.rect(L - 3, T - 3, xx - L + 3, B - T + 6);
    c.clip();
    path(points, color, 2.6);
    c.restore();
    const j = Math.min(49, Math.floor(f * 50));
    dot(xx, lerp(points[j][1], points[j + 1][1], 50 * f - j), 5, '#fff', jade, 2);
  } else path(points, color, 2.5);
  if (w > 500) points.forEach(([a, b]) => dot(a, b, 2.2, '#103541', color, 1.2));
  line(ax, T, ax, B, '#ecfffe88', 1, [3, 5]);
  if (i > 0 && showMean > 0.95) {
    line(ax, my, ax, ay, gold, 2.5);
    dot(ax, my, 3.6, gold);
  }
  dot(ax, ay, 12, '#77fadc35');
  dot(ax, ay, 5.2, '#10343c', jade, 2.8);
  c.restore();
  if (showMean > 0.95) {
    const isLeft = idx > 24;
    if (i === 2 && center > 0.01 && center < 0.99) {
      const x0 = ax + (isLeft ? 22 : -22),
        a = y(row[idx]);
      line(x0, a, x0, ay, gold, 1.8);
      path(
        [
          [x0 - 4, ay - 6],
          [x0, ay],
          [x0 + 4, ay - 6],
        ],
        gold,
        2
      );
      if (ay - a > 33) box('− μ', x0, (a + ay) / 2, gold, '#372602', 14, L);
    }
    const txt = i === 1 ? 'μ = ' + fmt(mean, 4) : center === 1 ? 'μ = 0' : 'μ';
    const tx = isLeft ? L + 47 : R - 47;
    box(txt, tx, my, gold, '#392e1e', w < 510 ? 12 : 14, L);
    if (i >= 3 && deviation > 0.95 && (i !== 4 || spread > 0.75)) {
      const val = i >= 4 && spread === 1 ? '1' : 'σ';
      for (let k of [-1, 1])
        label((k === 1 ? '+' : '−') + val, tx, y(k * scale * factor) - 10, gold, 'center', 14, 'bold');
    }
  }
  const ref =
    i < 2
      ? 'x = ' + fmt(row[idx], 5)
      : i < 4
        ? 'd = ' + fmt(row[idx] - mean, 5)
        : 'z = ' + fmt(D.z[n][idx], 4);
  const morph = (i === 2 && center < 1) || (i === 4 && spread < 1);
  const suffix = morph ? (i === 2 ? '减去均值' : '除以标准差') : ref;
  box(D.wave[idx] + ' nm    ' + suffix, ax, 12, '#d4fbef', '#164e43', w < 510 ? 12 : 14, L - 6);
}
function carsChart(i, t) {
  const p = paper($('plot')),
    { c, w, line, box, dot, label } = p;
  const end = i === 6,
    d = D.steps[end ? D.best : i],
    prev = i ? D.steps[i - 1] : null;
  const { x, y, L, R, T, B } = axes(p, 0, 0.32, (v) => fmt(v, 2), state.sorted);
  const phase = i === 0 && state.time === 0 ? 1 : ramp(t, 0.01, 0.32),
    mark = i === 0 && state.time === 0 ? 1 : ramp(t, 0.36, 0.65);
  const orderFor = (r) => [...r.rank, ...D.wave.map((_, k) => k).filter((k) => !r.current.includes(k))];
  const order = orderFor(d),
    past = prev ? orderFor(prev) : order;
  const pxFor = (k) => x(lerp(k, lerp(past.indexOf(k), order.indexOf(k), phase), state.sortPosition));
  hitMap = { x, L, R, order: state.sorted ? order : null, locations: D.wave.map((_, i) => pxFor(i)) };
  const bw = ((R - L) / 51) * 0.72;
  const limit = d.coeff[d.rank[d.keep.length - 1]];
  const by = y(limit);
  if (!end && mark) {
    c.globalAlpha = mark;
    line(L, by, R, by, '#ffca73cc', 1.2, [4, 4]);
    c.globalAlpha = 1;
  }
  if (state.sorted && !end) {
    const divider = x(d.keep.length - 0.5);
    line(divider, T, divider, B, '#ffde9a', 1, [3, 4]);
  }
  const finalSel = D.chosen;
  for (let j = 0; j < 51; j++) {
    const k = order[j],
      px = pxFor(k);
    const kept = end ? finalSel.includes(k) : d.keep.includes(k);
    const height = lerp(prev?.coeff[k] || 0, d.coeff[k] || 0, phase);
    const gone = !d.current.includes(k);
    const h = Math.max(0, B - y(height)),
      top = B - h;
    let col = end ? gold : kept ? jade : burnt;
    if (!end && mark < 1) {
      const active = ramp(mark, j / 120, j / 120 + 0.55);
      const rgb = kept ? [101, 237, 190] : [255, 153, 117];
      col = 'rgb(' + rgb.map((v, k) => Math.round(lerp([136, 194, 233][k], v, active))).join(',') + ')';
    }
    if (k === state.wave) {
      c.fillStyle = '#dcfff01d';
      c.fillRect(px - bw * 0.68, T, bw * 1.36, B - T);
      line(px, T, px, B, '#cae9ed9c', 1, [4, 4]);
    }
    if (h > 0.15) {
      c.globalAlpha = gone ? 1 - phase : 1;
      c.fillStyle = col;
      c.beginPath();
      c.roundRect(px - bw / 2, top, bw, h, Math.min(3, h / 2));
      c.fill();
      if (!kept && !gone && mark > 0.5 && h > 4) {
        c.save();
        c.clip();
        for (let v = B; v > top - 9; v -= 5) line(px - bw / 2, v + 3, px + bw / 2, v - 3, '#60211672');
        c.restore();
      }
      c.globalAlpha = 1;
    }
    // A separate strip keeps discarded wavelengths identifiable after their bars vanish.
    c.fillStyle = gone ? '#72909560' : col;
    const sh = gone ? 2 : kept ? 5 : 3;
    c.fillRect(px - bw / 2, B + 3, bw, sh);
    if (k === state.wave) dot(px, top, 4.1, '#16313a', 'white', 2);
  }
  if (!end && mark > 0.8 && w > 480) {
    const right = state.sorted || state.wave <= 26;
    const y0 = T + 16;
    const x0 = right ? R - 60 : L + 60;
    box('保留下限 ' + fmt(limit, 4), x0, y0, '#ffe2a9', '#563800', 13, L);
  }
  const k = state.wave;
  const at = pxFor(k);
  const msg =
    D.wave[k] +
    ' nm' +
    (w < 480 ? '' : d.coeff[k] !== undefined ? '   |β| = ' + fmt(d.coeff[k], 4) : '   已淘汰');
  box(msg, at, 12, '#d4fbef', '#164e43', w < 480 ? 12 : 14, L);
}
function miniatures(step) {
  const n = state.sample,
    k = state.wave;
  const stages = [D.x[n], D.x[n].map((v) => v - D.mu[n]), D.z[n]];
  const active = step < 2 ? 0 : step < 4 ? 1 : 2;
  document.querySelectorAll('.mini').forEach((el, j) => {
    const v = stages[j],
      p = paper(el.querySelector('canvas')),
      { w, h, line, path, dot, label } = p;
    const color = j === active ? '#00745c' : '#61818a';
    const x = (i) => 5 + ((w - 10) * i) / 50,
      y = (a) => 6 + (h - 25) * (1 - (a - [0.63, -0.08, -2.4][j]) / [0.24, 0.16, 4.8][j]);
    el.classList.toggle('active', j === active);
    el.querySelector('b').textContent = fmt(v[k], 4);
    const ref = j ? 0 : D.mu[n];
    line(4, y(ref), w - 4, y(ref), '#bc8b42', 1, [4, 3]);
    line(x(k), 3, x(k), h - 17, '#8da5ab', 1, [3, 3]);
    path(
      v.map((a, i) => [x(i), y(a)]),
      color,
      j === active ? 2.2 : 1.6
    );
    dot(x(k), y(v[k]), 4, 'white', color, 2);
    label('500', 4, h - 7, '#657981', 'left', 12);
    label('1000', w - 4, h - 7, '#657981', 'right', 12);
  });
}
function errors(i, t) {
  const p = paper($('errorPlot')),
    { w, h, line, label, path, dot } = p;
  const x = (j) => (w < 350 ? 10 + ((w - 23) * j) / 5 : 46 + ((w - 67) * j) / 5);
  const y = (v) => 12 + ((h - 37) * (0.06 - v)) / 0.016;
  const stop = Math.min(i, 5),
    pts = D.steps.map((s, j) => [x(j), y(s.error)]);
  for (const level of [0.044, 0.052, 0.06]) {
    const b = y(level);
    line(x(0), b, x(5), b, '#dce5e5', 1, [3, 5]);
    if (w >= 350) label(level.toFixed(3), x(0) - 9, b, '#567075', 'right', 13);
  }
  const best = bestAt(stop);
  for (let j = 0; j <= 5; j++) {
    const [a, b] = pts[j];
    label(j + 1, a, h - 8, j === stop && i !== 6 ? '#006e5a' : '#60767b', 'center', 14);
    if (j > stop) continue;
    if (j) {
      const [ax, ay] = pts[j - 1],
        f = i === j ? ramp(t, 0, 0.26) : 1;
      line(ax, ay, lerp(ax, a, f), lerp(ay, b, f), '#087c66', 2);
      if (f < 1) continue;
    }
    if (j === best) dot(a, b, 8.5, '#feedcc');
    dot(
      a,
      b,
      j === best ? 4.5 : 3.4,
      j === best ? '#bd7100' : j === i ? '#007960' : 'white',
      j === best ? '#b16800' : '#007960',
      1.7
    );
    if (j === best && w > 315)
      label(fmt(D.steps[j].error, 5), clip(a, 31, w - 30), b - 13, '#905300', 'center', 13, 'bold');
  }
}
