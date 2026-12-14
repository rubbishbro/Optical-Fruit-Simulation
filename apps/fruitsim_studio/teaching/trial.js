// This is a teaching reveal sequence. The offline file includes all reference results.
let trial = 'blind',
  decision = null,
  guarded = false;
const canVisit = (key) => !guarded || key === 'compare' || key === 'signal';
const trialActive = () => state.scene === 'compare' && trial !== 'lecture';
const isBlind = () => trialActive() && trial === 'blind';
const parameters = {
  raw: 'PLS 5 成分',
  sg: 'SG 窗长 9、二次多项式 · PLS 5 成分',
  snv: '逐行 SNV · PLS 5 成分',
  pca: 'SNV · PCA 3 成分 · PLS 3 成分',
  pls: 'SNV · CARS 6 轮、衰减 0.72、最少 8 列 · PLS 5 成分',
  mlr: 'SNV · 最小二乘，去掉常数方向',
  svr: 'SNV · RBF，C = 1，ε = 0.05，γ = scale',
  rf: 'SNV · 150 棵树，最大深度 8',
};
function enterTrial(mode) {
  pause();
  if (mode === 'locked') {
    if (!isBlind()) return;
    const key = flowKeys[prefs.flow];
    decision = Object.freeze({
      key,
      index: prefs.flow,
      title: D.flows[key].title,
      parameters: parameters[key],
      fit: [...D.fit],
      val: [...D.val],
      source: D.sha,
      seed: D.seed,
    });
  }
  if (mode === 'blind') decision = null;
  trial = mode;
  state.time = 0;
  openCourse();
  draw();
}
function trialControls() {
  const active = trialActive(),
    blind = isBlind(),
    compare = state.scene === 'compare';
  if (compare) guarded = active;
  $('trial').hidden = !compare;
  $('confirmFlow').hidden = !blind;
  $('lecture').hidden = !active;
  $('restart').hidden = blind;
  $('trialNote').textContent = !compare
    ? ''
    : blind
      ? '盲选 · 只看校准集'
      : decision
        ? '已锁定 ' + decision.title
        : '讲解回放';
  $('lineage').hidden = state.scene === 'signal';
}
function blindComparison() {
  const k = prefs.flow,
    m = flowList[k],
    cv = flowList.map((f) => f.cv);
  const ref = k === 0 ? D.flows.sg : D.flows.raw;
  const scores = m.scores,
    deltas = scores.map((v, i) => v - ref.scores[i]),
    wins = deltas.filter((d) => d < 0).length;
  const batches = D.refits.map((r) => r.batch.replace('SM-', ''));
  const eq = mt('E') + equal + frac('E₁ + E₂ + E₃ + E₄', '4');
  return {
    context: '80 条校准样本　/　按批次四折　/　目标为数学合成量',
    part: '未揭示留出集',
    probe: flowProbe,
    rule: eq,
    caption: '先比较同一批次，再比较均值',
    axis: (i) => ['每次验证一个批次 · RMSE', '同一批次的误差差值', '八条流程 · 四折平均 RMSE'][i],
    legend: (i) =>
      i === 0
        ? [
            [jade, m.title],
            [blue, ref.title, 'dash'],
          ]
        : i === 1
          ? [
              [jade, '当前 − 参照'],
              [gold, '负值表示改善'],
            ]
          : [
              [jade, '四折均值'],
              [gold, '当前候选'],
            ],
    steps: [
      [
        '分组',
        '逐批次检查误差',
        '每折只用三个批次的 60 条样本拟合，另一个批次的 20 条用来检查误差。每折独立拟合 PCA 或重新筛选 CARS 波长。',
        '80 = 60 + 20',
        valEq('第 1 折', f6(scores[0])),
      ],
      [
        '逐折',
        '平均更好，是否每折都好？',
        '对照 ' + ref.title + '。当前流程在 ' + wins + ' 折的误差更小。负值表示同一批次上的误差降低。',
        'Δⱼ = Eⱼ − Eⱼ⁽参照⁾',
        valEq('平均差', f6(m.cv - ref.cv)),
      ],
      [
        '选择',
        '选定要检验的流程',
        '点击柱子切换候选，核对参数和数据划分。锁定后才会展示该流程在最后两个批次上的结果。',
        eq,
        valEq(frac(f6(total(scores)), 4), f6(m.cv)),
      ],
    ],
    stats: [
      ['四折均值', f6(m.cv)],
      ['优于参照', wins + ' / 4 折'],
    ],
    rows: [
      ['当前候选', m.title, true],
      ['参照', ref.title],
      ...scores.map((v, i) => [batches[i], f6(v)]),
    ],
    lower: '校准集 · 八条流程',
    note: '点选候选流程',
    hint: parameters[flowKeys[k]] + '。锁定后保留同一拆分与参数。',
    detail:
      '比较的是整条流程的分组交叉验证误差。每折只使用训练部分。' +
      parameters[flowKeys[k]] +
      '。四折均值并非所有残差合并后的均方根。',
    table: table(
      ['流程', ...batches, '平均'],
      flowList.map((f) => [f.title, ...f.scores.map((v) => f6(v)), f6(f.cv)])
    ),
    mini: (p) =>
      series(p, cv, { mini: true, k, bars: true, tick: (j) => flowLabels[j], click: selectProbe }),
    draw(p, i, t) {
      if (i === 2)
        return series(p, cv, {
          k,
          bars: true,
          tick: (j) => flowLabels[j],
          reveal: t,
          click: selectProbe,
          tag: m.title + '　' + f6(m.cv),
        });
      const vals = i ? deltas : scores;
      series(p, vals, {
        bars: true,
        second: i ? null : ref.scores,
        tick: (j) => batches[j],
        reveal: t,
        ref: i ? 0 : null,
      });
    },
  };
}
function lockedComparison(n) {
  const m = D.flows[decision.key],
    err = residual(m, n),
    j = n - D.fit.length;
  const equation = mt('RMSE') + equal + root(frac('∑ᵢ eᵢ²', '40'));
  return {
    context: '已锁定 · ' + decision.title + '　/　B005 与 B006　/　数学合成目标',
    part: '留出复核',
    probe: [
      '留出样本',
      D.val.map((i) => D.ids[i]),
      () => j,
      (v) => {
        state.sample = D.val[v];
        $('sample').value = state.sample;
      },
    ],
    axis: '留出集 · 预测减合成目标',
    legend: [
      [jade, '残差'],
      [gold, '当前样本'],
    ],
    rule: equation,
    caption: '只揭示锁定流程',
    steps: [
      [
        '预测',
        '查看锁定流程的预测',
        '使用全部校准样本拟合一次，保持选定的处理方式与参数。',
        'eᵢ = ŷᵢ − yᵢ',
        valEq(f6(m.pred[n]) + ' − ' + f6(D.y[n]), f6(err)),
      ],
      [
        '复核',
        '比较校准与留出误差',
        '最后两批只用于复核。进入讲解回放可以比较其他流程，但重新选择将失去独立检验的意义。',
        equation,
        valEq('留出 RMSE', f6(m.rmse)),
      ],
    ],
    stats: [
      ['四折均值', f6(m.cv)],
      ['留出 RMSE', f6(m.rmse)],
    ],
    rows: [
      ['已锁定', decision.title, true],
      ['合成目标', f6(D.y[n])],
      ['预测', f6(m.pred[n])],
      ['残差', f6(err)],
      ['留出 R²', f4(m.r2)],
    ],
    lower: '留出残差',
    note: '切换样本不改变流程',
    hint: decision.parameters,
    detail:
      decision.parameters +
      '。校准 ' +
      decision.fit.length +
      ' 条，留出 ' +
      decision.val.length +
      ' 条，种子 ' +
      decision.seed +
      '，数据摘要 ' +
      decision.source,
    mini: (p) => residualPlot(p, m, n),
    draw: (p, i, t) =>
      series(
        p,
        D.val.map((a) => residual(m, a)),
        {
          k: j,
          reveal: t,
          bars: true,
          tick: sampleTicks,
          click: selectProbe,
          tag: D.ids[n] + '　' + f6(err),
        }
      ),
  };
}
function lineage() {
  const columns = D.chosen.map((j) => D.wave[j]).join('、');
  const trace = [
    ['raw', '分批', '120 × 51', '校准 B001–004，留出 B005–006'],
    ['snv', 'SNV', '120 × 51', '逐行计算总体标准差'],
    ['cars', 'CARS', '80 × 51 → 80 × 15', '只用校准集，每轮抽取 64 行'],
    ['pls', 'PLSR', '80 × 15 → 5 成分', '80 条拟合，40 条独立预测'],
    ['compare', '流程选择', '4 × (60 + 20)', '折内重拟合，再按流程比较'],
    ['metrics', '留出评估', '40 × 1', '合成目标与预测残差'],
    ['pca', '替代分支 PCA', '80 × 51 → 3 成分', '用校准集拟合，再投影其余样本'],
  ];
  const action = (k, t) =>
    trialActive() || k === state.scene ? t : '<button data-scene="' + k + '">' + t + '</button>';
  showModal(
    '计算流程 · v3 合成案例',
    '<p>目标 synthetic_ssc_proxy 为合成代理量，与探测器的无标签物理实验分开。下表展示 SNV、CARS 和 PLSR 主流程。PCA 可独立替代选列。</p>' +
      table(
        ['步骤', '矩阵或规模', '拟合范围'],
        trace.map(([k, title, size, note]) => [action(k, title), size, note])
      ) +
      '<h3>原始波长映射 · nm</h3><p>' +
      columns +
      '</p><h3>三种交叉验证误差</h3>' +
      table(
        ['范围', '误差', '用途'],
        [
          ['CARS 轮内', f6(D.steps[D.best].error), '筛选候选列'],
          ['固定 15 列', f6(D.pls.originalCV), '固定列后的 PLS'],
          ['整条流程', f6(D.flows.pls.cv), '每折重新筛选'],
        ]
      ) +
      '<h3>各折 CARS 实际选列</h3>' +
      table(
        ['验证批次', '训练 / 验证', '波长 (nm)'],
        D.refits.map((f) => [
          f.batch,
          f.train.length + ' / ' + f.test.length,
          f.columns.map((j) => D.wave[j]).join('、'),
        ])
      ) +
      '<p>v3 · ' +
      D.experiment +
      ' · 种子 ' +
      D.seed +
      '<br>' +
      D.sha +
      '</p>'
  );
}
$('confirmFlow').onclick = () => enterTrial('locked');
$('lecture').onclick = () => enterTrial('lecture');
$('restart').onclick = () => enterTrial('blind');
$('lineage').onclick = lineage;
$('details').addEventListener('click', (e) => {
  const scene = e.target.closest('[data-scene]')?.dataset.scene;
  if (scene && !trialActive()) {
    $('modal').close();
    selectScene(scene);
  }
});
