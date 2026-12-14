const $ = (id) => document.getElementById(id);
const round = (v, d = 3) => Number(v).toFixed(d),
  pc = (v, d = 2) => round(100 * v, d) + '%';
const rows = (list) =>
  '<div class="values">' +
  list
    .map(
      ([k, v, em]) =>
        '<div class="between"><span>' +
        k +
        '</span><b class="' +
        (em ? 'em' : '') +
        '">' +
        v +
        '</b></div>'
    )
    .join('') +
  '</div>';
const metrics = (list) =>
  '<div class="metrics">' +
  list.map(([k, v]) => '<div>' + k + '<strong>' + v + '</strong></div>').join('') +
  '</div>';
const rule = (a, b) => '<div class="rule">' + a + '<small>' + b + '</small></div>';
const tell = (id, t) => ($(id).textContent = t),
  html = (id, t) => ($(id).innerHTML = t);
const tone = (c, name) => '<span><i style="background:' + c + '"></i>' + name + '</span>';
export { $, tell, html, round, pc, rows, metrics, rule, tone };
