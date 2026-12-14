// All chart coordinates are derived from the snapshot, including during a seek.
const darkGreen = '#00755f',
  orange = '#bd660f',
  ink = '#25484c',
  pale = '#9ab5c2';
function rangeOf(a, bars = false) {
  let lo = Math.min(...a),
    hi = Math.max(...a);
  if (bars) {
    lo = Math.min(0, lo);
    hi = Math.max(0, hi);
  }
  const span = hi - lo || 1;
  return [bars && lo === 0 ? 0 : lo - 0.08 * span, hi + 0.1 * span];
}
function frameAxes(p, domain, mini = false) {
  const { w, h, label, line } = p,
    [lo, hi] = domain;
  const L = w < 450 ? 46 : 62,
    R = w - (w < 450 ? 24 : 34),
    T = mini ? 9 : 33,
    B = h - (mini ? 21 : 29);
  const x = (f) => lerp(L, R, f),
    y = (v) => lerp(B, T, (v - lo) / (hi - lo));
  const count = mini ? 2 : 4,
    digits = clip(Math.ceil(-Math.log10((hi - lo) / count)) + 1, 0, 4);
  for (let k = 0; k <= count; k++) {
    const a = lerp(lo, hi, k / count);
    line(L, y(a), R, y(a), mini ? '#d9e5e3' : grid, 1, [4, 5]);
    label(fmt(a, digits), L - 7, y(a), mini ? ink : light, 'right', w < 480 ? 11 : 13);
  }
  if (lo <= 0 && hi >= 0) line(L, y(0), R, y(0), mini ? '#96b6ad' : '#779998', 1);
  return { x, y, T, B, L, R };
}
function series(p, a, opt = {}) {
  const { w, h, path, line, label, dot, box, c } = p,
    n = a.length;
  const {
    mini = false,
    k = -1,
    bars = false,
    second = null,
    reveal = 1,
    mark = true,
    shade = null,
    color = mini ? darkGreen : jade,
    refColor = mini ? '#789bb2' : blue,
    tick = (j) => j + 1,
    click,
    ref,
    tag,
    domain,
  } = opt;
  const { x, y, T, B, L, R } = frameAxes(
    p,
    domain || rangeOf(second ? a.concat(second) : a, bars),
    mini
  );
  const width = (R - L) / n,
    X = (j) => x((j + 0.5) / n);
  if (shade) {
    c.fillStyle = mini ? '#00755f18' : '#ffce7521';
    c.fillRect(X(shade[0]) - width / 2, T, width * (shade[1] - shade[0] + 1), B - T);
  }
  if (ref != null) line(L, y(ref), R, y(ref), mini ? orange : gold, 1.3, [5, 4]);
  const ticks = Math.min(n - 1, w < 460 ? 3 : w < 680 ? 5 : Math.min(10, n - 1));
  const tickIds =
    opt.ticks || ids(ticks + 1).map((r) => Math.round((r * (n - 1)) / Math.max(1, ticks)));
  tickIds.forEach((j) =>
    label(tick(j), X(j), B + (mini ? 13 : 17), mini ? ink : light, 'center', w < 480 ? 11 : 13)
  );
  const xy = (v, j) => [X(j), y(v)];
  if (second && !bars) path(second.map(xy), refColor, 1.6, [4, 3]);
  if (bars) {
    const bw = Math.max(1, Math.min(width * 0.64, 56));
    a.forEach((v, j) => {
      const u = clip(reveal * n - j);
      const col = opt.colors?.[j] || color;
      const top = y(v * u);
      c.fillStyle = j === k ? (mini ? orange : gold) : col;
      c.beginPath();
      c.roundRect(X(j) - bw / 2, Math.min(y(0), top), bw, Math.abs(y(0) - top), Math.min(3, bw / 3));
      c.fill();
    });
  } else {
    const len = reveal * (n - 1),
      m = Math.floor(len),
      points = a.slice(0, m + 1).map(xy);
    if (m < n - 1) points.push(xy(lerp(a[m], a[m + 1], len - m), len));
    if (opt.area)
      path([[X(0), B], ...points, [X(len), B]], mini ? '#00866713' : '#5cdbbe1e', 1, [], true);
    path(points, color, mini ? 1.8 : 2.3);
    if (n <= 62)
      for (let j = 0; j <= m; j++)
        dot(X(j), y(a[j]), mini ? 2.1 : 2.7, mini ? 'white' : '#17343e', opt.colors?.[j] || color, 1.4);
    if (reveal < 1) dot(...points.at(-1), 4.3, mini ? orange : gold);
  }
  if (k >= 0 && mark) {
    line(X(k), T, X(k), B, mini ? '#bc7c32' : '#ffffff78', 1, [3, 4]);
    dot(X(k), y(a[k]), mini ? 3.7 : 5, mini ? orange : gold, mini ? 'white' : '#102732', 1.8);
    if (!mini)
      box(tag || tick(k) + '　' + short(a[k]), X(k), 13, '#dafbf0', '#12483d', w < 510 ? 12 : 14);
  }
  if (second && bars) path(second.map(xy), refColor, 1.6, [4, 3]);
  if (click) targets[c.canvas.id] = (pos) => click(clip(Math.floor((pos - L) / width), 0, n - 1));
  return { X, y, L, R, T, B };
}
const waveTick = (j) => D.wave[j];
const wavelength = (p, a, k, opts = {}) =>
  series(p, a, { tick: waveTick, k, click: selectProbe, ...opts });
function cloud(p, X, Y, k, opts = {}) {
  const { w, h, dot, label, line, box } = p,
    { mini = false, progress = 1, diagonal = false, click, tag } = opts;
  const vx = rangeOf(diagonal ? X.concat(Y) : X),
    vy = diagonal ? vx : rangeOf(Y);
  const { x, y, L, R, T, B } = frameAxes(p, vy, mini),
    xx = (v) => x((v - vx[0]) / (vx[1] - vx[0]));
  const digits = vx[1] - vx[0] < 1 ? 2 : 1;
  const m = w < 450 ? 3 : 6;
  for (let j = 0; j <= m; j++) {
    line(x(j / m), T, x(j / m), B, mini ? '#dde9e6' : grid, 1, [4, 4]);
    label(short(lerp(...vx, j / m), digits), x(j / m), B + 14, mini ? ink : light, 'center', 12);
  }
  if (diagonal) line(L, B, R, T, mini ? orange : gold, 1.3, [4, 4]);
  else if (vy[0] < 0 && vy[1] > 0) line(L, y(0), R, y(0), mini ? orange : gold, 1, [5, 4]);
  const pts = X.map((v, j) => [xx(v), y(lerp(diagonal ? v : 0, Y[j], progress))]);
  pts.forEach(([a, b], j) =>
    dot(a, b, mini ? 2.7 : 3.6, opts.colors?.[j] || (mini ? darkGreen : jade))
  );
  const [a, b] = pts[k];
  line(a, diagonal ? y(X[k]) : clip(y(0), T, B), a, b, mini ? orange : gold, 2);
  dot(a, b, mini ? 4 : 6, mini ? orange : gold, mini ? 'white' : '#13343c', 2);
  if (!mini) box(tag, a, 13, '#dafbf0', '#12483d', w < 510 ? 12 : 14);
  if (click)
    targets[p.c.canvas.id] = (u, v) => {
      const dist = (j) => Math.hypot(pts[j][0] - u, pts[j][1] - v);
      click(pts.reduce((best, _, j) => (dist(j) < dist(best) ? j : best), 0));
    };
}
