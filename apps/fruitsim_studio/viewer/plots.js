import { position } from './analysis.js';
import { $, round } from './ui.js';
export function createPlots(model, getViewer) {
  const { s, db, ray, radius, wave, ring } = model;
  function paper(el, w = el.clientWidth, h = el.clientHeight) {
    const r = Math.min(2, devicePixelRatio),
      c = el.getContext('2d');
    if (!w || !h) return;
    if (el.width !== Math.round(w * r) || el.height !== Math.round(h * r)) {
      el.width = Math.round(w * r);
      el.height = Math.round(h * r);
    }
    c.setTransform(r, 0, 0, r, 0, 0);
    c.clearRect(0, 0, w, h);
    c.font = '14px "Times New Roman","SimSun","Noto Serif CJK SC",serif';
    c.textBaseline = 'middle';
    return c;
  }
  function annotations() {
    const viewer = getViewer();
    const el = $('labels'),
      w = $('view').clientWidth,
      h = $('view').clientHeight;
    el.style.height = h + 'px';
    const c = paper(el, w, h);
    if (!c || !viewer || w < 490 || !$('empty').hidden) return;
    const pins =
      s.mode === 'rig'
        ? [
            ['苹果表面', [-17, 14, 20], false, 0.28],
            ['环形灯具', [33, -19 - s.offset, 16], true, 0.61],
            ['探测器', [0, -42.4 - 1.25 * s.offset, 10], false, 0.78],
          ]
        : s.mode === 'section'
          ? s.close
            ? [
                ['照明环', [-radius(), 45, 0], false, 0.29],
                ['探测面', [0.7, 40.2, 0], true, 0.53],
                ['果皮', [3, 39.35, 0], true, 0.73],
              ]
            : [
                ['果肉', [-12, 0, 0], false, 0.5],
                ['果皮 · 1 mm', [38, 10, 0], true, 0.38],
                ['光源平面', [-radius(), 45, 0], false, 0.22],
              ]
          : s.mode === 'photon' && ray()
            ? [
                ['入射点', position(ray().pts[0]), true, 0.35],
                ['探测面', [0, 40.2, 0], false, 0.25],
              ]
            : [];
    for (const [text, p, right, fy] of pins) {
      const [x, y, z] = viewer.project(p);
      if (x < 0 || x > w || y < 5 || y > h - 5 || z > 1 || z < -1) continue;
      const tx = right ? w - 26 : 26,
        ty = h * fy,
        end = tx + (right ? -1 : 1) * (c.measureText(text).width + 10);
      c.strokeStyle = '#add4d3aa';
      c.lineWidth = 1;
      c.beginPath();
      c.moveTo(end, ty);
      c.lineTo(end * 0.58 + x * 0.42, ty);
      c.lineTo(x, y);
      c.stroke();
      c.beginPath();
      c.arc(x, y, 3.5, 0, Math.PI * 2);
      c.fillStyle = '#ffca73';
      c.fill();
      c.textAlign = right ? 'right' : 'left';
      c.lineWidth = 3;
      c.strokeStyle = '#0b2732be';
      c.lineJoin = 'round';
      c.strokeText(text, tx, ty);
      c.fillStyle = '#effffe';
      c.fillText(text, tx, ty);
    }
  }
  function scale(w) {
    const all = db.rings.flatMap((r) => r.spectra),
      nm = all.map((q) => q.wavelength_nm);
    const lo = Math.min(...nm),
      hi = Math.max(...nm);
    return {
      x: (v) => (hi === lo ? w / 2 : 20 + ((w - 44) * (v - lo)) / (hi - lo)),
      max: Math.max(1e-9, ...all.map((q) => q.detected_reflectance * 110)),
    };
  }
  function nearest(target) {
    const { x } = scale($('plot').clientWidth);
    const dx = (row) => Math.abs(x(row.wavelength_nm) - target);
    const list = ring().spectra;
    return list.reduce((best, row, j) => (dx(row) < dx(list[best]) ? j : best), 0);
  }
  function spectrum() {
    const el = $('plot'),
      w = el.clientWidth,
      h = el.clientHeight,
      c = paper(el);
    if (!c) return;
    const { x, max } = scale(w),
      y = (v) => h - 11 - (v / max) * (h - 30);
    for (let i = 0; i <= 4; i++) {
      c.beginPath();
      c.strokeStyle = '#d7e5e5';
      c.setLineDash([3, 5]);
      c.moveTo(14, y((max * i) / 4));
      c.lineTo(w - 15, y((max * i) / 4));
      c.stroke();
    }
    c.setLineDash([3, 3]);
    c.beginPath();
    c.moveTo(x(wave()), 16);
    c.lineTo(x(wave()), h - 4);
    c.strokeStyle = '#b2762e';
    c.stroke();
    c.setLineDash([]);
    db.rings.forEach((ring, k) => {
      const color = k ? '#648cc0' : '#007b63';
      c.strokeStyle = color;
      c.lineWidth = 1.95;
      c.beginPath();
      ring.spectra.forEach((row, i) =>
        c.lineTo(x(row.wavelength_nm), y(100 * row.detected_reflectance))
      );
      c.stroke();
      ring.spectra.forEach((row, i) => {
        const v = row.detected_reflectance,
          a = x(row.wavelength_nm),
          b = y(v * 100);
        c.beginPath();
        c.arc(a, b, row.wavelength_nm === wave() ? 4.8 : 3, 0, Math.PI * 2);
        c.fillStyle = row.wavelength_nm === wave() ? color : 'white';
        c.fill();
        c.stroke();
        if (w > ring.spectra.length * 84 || row.wavelength_nm === wave()) {
          c.textAlign = i === ring.spectra.length - 1 ? 'right' : i === 0 ? 'left' : 'center';
          c.fillStyle = color;
          c.font = (row.wavelength_nm === wave() ? 'bold 14px' : '13px') + ' "Times New Roman",serif';
          c.fillText(round(v * 100, 4), a, b - 12);
        }
      });
    });
  }
  return { annotations, spectrum, nearest };
}
