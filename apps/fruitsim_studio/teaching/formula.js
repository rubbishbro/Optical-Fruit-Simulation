// Native MathML keeps the teaching page usable offline, including the enlarged view.
const variable = (text) => '<mi>' + text + '</mi>';
const num = (text) => '<mn>' + text + '</mn>';
const row = (body) => '<mrow>' + body + '</mrow>';
const equal = '<mo>=</mo>',
  minus = '<mo>−</mo>',
  approx = '<mo>≈</mo>';
const sub = (x, j) => '<msub>' + x + row(j) + '</msub>';
const square = (x) => '<msup>' + row(x) + '<mn>2</mn></msup>';
const root = (x) => '<msqrt>' + x + '</msqrt>';
const ratio = (a, b) => '<mfrac>' + row(a) + row(b) + '</mfrac>';
const parens = (x) => '<mo>(</mo>' + x + '<mo>)</mo>';
const sum = (j, n) =>
  '<munderover><mo>∑</mo>' + row(variable(j) + equal + num(1)) + n + '</munderover>';
const math = (body) => '<math display="block">' + body + '</math>';
const tint = (body, active = true) => (active ? '<mrow class="tinted">' + body + '</mrow>' : body);
const xi = sub(variable('x'), variable('i')),
  zi = sub(variable('z'), variable('i')),
  di = sub(variable('d'), variable('i'));
const N = variable('N'),
  mu = variable('μ'),
  sigma = variable('σ');
const average = (a) => ratio(num(1), N) + sum('i', N) + a;
const star = '<mo>∗</mo>';
const argmin =
  '<munder><mtext>arg min</mtext><mrow><mn>1</mn><mo>≤</mo><mi>t</mi><mo>≤</mo><mn>6</mn></mrow></munder>';
const selectedRound = '<msup><mi>t</mi>' + star + '</msup>';
const errIndex = (t) => sub(variable('E'), t);
const keepIndex = (t) => sub(variable('k'), t);
const coeff = '<mo>|</mo>' + sub(variable('β'), '<mi>t</mi><mo>,</mo><mi>j</mi>') + '<mo>|</mo>';
const absWeight = sub(variable('w'), '<mi>t</mi><mo>,</mo><mi>j</mi>');
const rule =
  keepIndex(variable('t')) +
  equal +
  '<mi>max</mi>' +
  parens(
    '<mn>8</mn><mo>,</mo><mo>⌈</mo><mn>0.72</mn>' + sub(variable('p'), variable('t')) + '<mo>⌉</mo>'
  );
const optimum = selectedRound + equal + argmin + '<mspace width="0.2em"/>' + errIndex(variable('t'));
const y = sub(variable('y'), variable('a'));
const pred = sub('<mover><mi>y</mi><mo>^</mo></mover>', '<mi>a</mi><mo>,</mo><mi>t</mi>');
const cv =
  errIndex(variable('t')) +
  equal +
  root(ratio(num(1), variable('n')) + sum('a', variable('n')) + square(parens(y + minus + pred)));
const snvEquations = [
  '<mi mathvariant="bold">x</mi>' +
    equal +
    parens('<msub><mi>x</mi><mn>1</mn></msub><mo>,</mo><mo>…</mo><mo>,</mo>' + sub(variable('x'), N)),
  mu + equal + average(xi),
  di + equal + xi + minus + mu,
  sigma + equal + root(average(square(di))),
  zi + equal + ratio(di, sigma),
  average(zi) + equal + num(0),
];
const varianceZ = average(square(zi)) + equal + num(1);
const roundError = (r) => D.steps[r].folds.reduce((s, f) => s + f.sse, 0);
function snvFull(i) {
  const a = tint(xi, i === 0) + minus + tint(mu, i === 1);
  return tint(zi, i === 5) + equal + ratio(tint(a, i === 2), tint(sigma, i === 3 || i === 4));
}
function snvCalculation(n, j) {
  const index = num(j + 1),
    x = D.x[n][j],
    m = D.mu[n],
    s = D.sd[n],
    result = fmt(D.z[n][j], 4);
  // Keep the substitution short while reproducing the displayed four-place result.
  let digits = 6;
  const rounded = (v) => Number(v.toFixed(digits));
  while (digits < 9 && fmt((rounded(x) - rounded(m)) / rounded(s), 4) !== result) digits++;
  return (
    sub(variable('z'), index) +
    approx +
    ratio(num(fmt(x, digits)) + minus + num(fmt(m, digits)), num(fmt(s, digits))) +
    approx +
    tint(num(result))
  );
}
function cvCalculation(r) {
  return (
    errIndex(num(r + 1)) +
    approx +
    root(ratio(num(fmt(roundError(r), 8)), num(D.fit.length))) +
    approx +
    tint(num(fmt(D.steps[r].error, 6)))
  );
}
function card(formula, caption) {
  return math(formula) + '<div class="caption">' + caption + '</div>';
}
function renderFormula(i) {
  const sn = state.scene === 'snv',
    n = state.sample,
    j = state.wave;
  let definition, example, caption;
  if (sn) {
    const x = D.x[n][j],
      m = D.mu[n],
      s = D.sd[n];
    caption = [
      'N = 51，当前为第 ' + (j + 1) + ' 个波长',
      fmt(m * 51, 6) + ' ÷ 51 ≈ ' + fmt(m, 6),
      fmt(x, 6) + ' − ' + fmt(m, 6) + ' ≈ ' + fmt(x - m, 6),
      '√(' + fmt(s * s * 51, 6) + ' ÷ 51) ≈ ' + fmt(s, 6),
      fmt(x - m, 6) + ' ÷ ' + fmt(s, 6) + ' ≈ ' + fmt(D.z[n][j], 4),
      '标准化后，均值为 0，均方值为 1',
    ][i];
    definition = snvFull(i);
    example = snvCalculation(n, j);
    $('formula').innerHTML = card(
      i === 5 ? snvEquations[5] + '<mspace width="0.7em"/>' + varianceZ : snvEquations[i],
      caption
    );
  } else {
    const final = i === D.steps.length,
      r = final ? D.best : i,
      d = D.steps[r];
    definition = cv;
    example = cvCalculation(r);
    caption = final
      ? '第 ' + (r + 1) + ' 轮输入 · ' + d.current.length + ' 个波长'
      : 'max(8, ⌈0.72 × ' + d.current.length + '⌉) = ' + d.keep.length;
    $('formula').innerHTML = card(final ? optimum : rule, caption);
  }
  $('general').innerHTML = math(definition);
  $('worked').innerHTML = math(example);
  $('derivation').title = sn ? '查看 SNV 分步公式与代入' : '查看 CARS 四折误差与筛选公式';
}
function derivationBlock(head, formula, body, active = false, example = '') {
  return (
    '<section class="proof-step' +
    (active ? ' current' : '') +
    '"><h3>' +
    head +
    '</h3>' +
    '<div class="notation">' +
    math(formula) +
    example +
    '</div><p>' +
    body +
    '</p></section>'
  );
}
function snvDetails() {
  const i = phaseIndex(),
    n = state.sample,
    j = state.wave,
    m = D.mu[n],
    s = D.sd[n],
    x = D.x[n][j],
    v = x - m;
  const texts = [
    'N 是这条光谱的波长数。' +
      selectedWave() +
      ' 是第 ' +
      (j + 1) +
      ' 列，反射率为 ' +
      fmt(x, 8) +
      '。每个样本单独计算。',
    '把同一行的 51 个值相加再除以 51。读数之和约为 ' +
      fmt(m * 51, 8) +
      '，均值约为 ' +
      fmt(m, 8) +
      '。',
    '当前波长的偏差约为 ' +
      fmt(x, 8) +
      ' − ' +
      fmt(m, 8) +
      ' ≈ ' +
      fmt(v, 8) +
      '。减去同一个常数后，任意两个波长的读数差保持不变。',
    '先平方，再取平均，最后开平方。偏差平方和约为 ' +
      fmt(s * s * 51, 8) +
      '，总体标准差约为 ' +
      fmt(s, 8) +
      '。本项目的分母为 N。',
    '把偏差除以这条光谱的标准差。' +
      selectedWave() +
      ' 的读数' +
      (v < 0 ? '低于' : '高于') +
      '该条光谱均值约 ' +
      fmt(Math.abs(D.z[n][j]), 4) +
      ' 个标准差。',
    '偏差之和为 0，偏差平方和为 Nσ²。除以非零标准差后，输出均值为 0、总体方差为 1。常量光谱在本项目中用 1 作除数，输出全零。',
  ];
  const headings = ['输入一条光谱', '求均值', '中心化', '计算总体标准差', '缩放', '检验均值与方差'];
  let html =
    '<p>' + D.ids[n] + '　·　' + selectedWave() + '　·　当前步骤以绿色标出。代入值已舍入。</p>';
  for (let k = 0; k < 6; k++) {
    let formula = snvEquations[k];
    if (k === 4) formula = snvFull(-1) + equal + ratio(di, sigma);
    const example = k === 4 ? math(snvCalculation(n, j)) : k === 5 ? math(varianceZ) : '';
    html += derivationBlock(k + 1 + '　' + headings[k], formula, texts[k], i === k, example);
  }
  return html;
}
function carsDetails() {
  const i = phaseIndex(),
    final = i === D.steps.length,
    r = final ? D.best : i,
    d = D.steps[r],
    j = state.wave,
    rank = d.rank.indexOf(j) + 1;
  const sampleSize =
    '<mi>m</mi>' + equal + '<mo>⌈</mo><mn>0.8</mn><mi>n</mi><mo>⌉</mo>' + equal + num(d.rows.length);
  const score = absWeight + equal + coeff;
  const select =
    sub(variable('S'), '<mi>t</mi><mo>+</mo><mn>1</mn>') +
    equal +
    '<msub><mtext>Top</mtext>' +
    keepIndex(variable('t')) +
    '</msub>' +
    parens(absWeight);
  const decision = !rank
    ? '该列已在之前的轮次被移除，本轮没有系数。'
    : '当前 |β| 约为 ' +
      fmt(d.coeff[j], 6) +
      '，排名第 ' +
      rank +
      '，' +
      (rank <= d.keep.length ? '进入候选子集。' : '落在保留范围之外。');
  let html =
    '<p>第 ' +
    (r + 1) +
    ' 轮　·　' +
    d.current.length +
    ' 个输入波长　·　探针 ' +
    selectedWave() +
    '</p>';
  html += derivationBlock(
    '1　用当轮输入列评估误差',
    cv,
    'Eₜ 表示本轮 RMSECV。n = 80，a 是校准样本编号，y 是合成代理目标，ŷ 是未使用该样本所在批次拟合的折外预测。40 条留出样本不参加计算。',
    !final
  );
  html +=
    '<table><thead><tr><th>验证批次</th><th>样本数</th><th>误差平方和</th></tr></thead><tbody>' +
    d.folds
      .map(
        (f) => '<tr><td>' + f.group + '</td><td>' + f.count + '</td><td>' + fmt(f.sse, 8) + '</td></tr>'
      )
      .join('') +
    '<tr class="chosen"><td>合计</td><td>' +
    D.fit.length +
    '</td><td>' +
    fmt(roundError(r), 8) +
    '</td></tr></tbody></table>' +
    math(cvCalculation(r)) +
    '<p>合并四折的误差平方和，除以样本总数后开平方。表格和代入值经过舍入。</p>';
  html += derivationBlock(
    '2　抽样拟合并按系数大小排序',
    sampleSize + '<mspace width="1em"/>' + score,
    '另从校准集抽取 64 条，用 5 个成分拟合 PLS。按波长 j 的系数绝对值降序排列。' +
      selectedWave() +
      ' 的权重由这一轮拟合决定。'
  );
  html += derivationBlock(
    '3　计算保留列数',
    rule,
    'pₜ 为本轮输入列数。保留 72%，向上取整，至少 8 列。因此本轮从 ' +
      d.current.length +
      ' 列中保留 ' +
      d.keep.length +
      ' 列。'
  );
  html += derivationBlock(
    '4　取排名靠前的候选波长',
    select,
    'Sₜ 是本轮评估的波长集合，Top 表示取权重最高的 kₜ 个波长索引。' +
      decision +
      (r === 5 ? ' 末轮产生的 8 列没有继续评估。' : '')
  );
  html += derivationBlock(
    '5　回到最优轮的输入子集',
    optimum +
      '<mspace width="1em"/><msup><mi>S</mi><mo>∗</mo></msup>' +
      equal +
      sub(variable('S'), selectedRound),
    '六轮比较后，最低值为 ' +
      fmt(D.steps[D.best].error, 6) +
      '。选中第 5 轮输入的 15 列，其中包括 840 nm。第 5 轮筛后的 11 列到第 6 轮才被评估。',
    final
  );
  return html;
}
$('derivation').onclick = () => {
  if (course()) return proof();
  const sn = state.scene === 'snv';
  showModal(sn ? 'SNV 公式推导' : 'CARS 公式与逐折计算', sn ? snvDetails() : carsDetails());
};
