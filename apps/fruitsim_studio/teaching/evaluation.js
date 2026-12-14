const flowLabels = ['原始', 'SG', 'SNV', 'PCA', 'CARS', 'MLR', 'SVR', 'RF'];
const flowProbe = ['建模流程', flowLabels, () => prefs.flow, (k) => (prefs.flow = k)];
const flowList = flowKeys.map((k) => D.flows[k]);
const rmseEq = mt('RMSE') + equal + root(frac('∑ᵢ eᵢ²', '40'));
const role = '合成目标　/　40 条留出样本　/　预测减目标';
const residual = (model, n) => model.pred[n] - D.y[n];
const sampleTicks = (k) => k + 81;
function residualPlot(p, model, n) {
  const values = D.val.map((k) => residual(model, k));
  series(p, values, {
    mini: true,
    k: n - 80,
    tick: sampleTicks,
    click: (k) => chooseSample(k + 80),
    bars: true,
    colors: values.map((v) => (v < 0 ? '#6599bf' : darkGreen)),
  });
}
factories.metrics = (n) => {
  const model = flowList[prefs.flow],
    j = n - 80,
    x = D.val.map((k) => D.y[k]),
    pred = D.val.map((k) => model.pred[k]),
    e = pred.map((v, k) => v - x[k]),
    sq = e.map((v) => v * v),
    abs = e.map(Math.abs);
  const sse = total(sq),
    mu = mean(x),
    sst = total(x.map((v) => (v - mu) ** 2));
  const eq = mt('R²') + equal + num(1) + minus + frac('∑ᵢ eᵢ²', '∑ᵢ (yᵢ − ȳ)²');
  return {
    context: role,
    part: model.title,
    probe: flowProbe,
    rule: rmseEq,
    caption: model.title + '　·　留出集',
    axis: (i) =>
      [
        '预测值 × 合成目标',
        '残差 · 按样本编号',
        '残差平方',
        '绝对误差',
        '残差与平均偏差',
        '平方误差与均值基准',
      ][i],
    legend: (i) => [
      [jade, '模型'],
      [gold, '当前样本'],
      ...(i === 5 ? [[blue, '均值基准', 'dash']] : i === 0 ? [[gold, '预测 = 目标', 'dash']] : []),
    ],
    steps: [
      [
        '预测',
        '从理想线读出偏离',
        '横轴为合成目标，纵轴为模型预测。沿虚线表示完全一致，点与虚线的竖直距离是绝对误差。',
        'ŷᵢ = f(xᵢ)',
        valEq('ŷ' + (n + 1), f6(pred[j])),
      ],
      [
        '残差',
        '保留误差的正负号',
        '用预测减去目标。正值表示高估，负值表示低估。下图始终显示同一组有符号残差。',
        'eᵢ = ŷᵢ − yᵢ',
        valEq(f6(pred[j]) + ' − ' + f6(x[j]), f6(e[j])),
      ],
      [
        'RMSE',
        '平方求平均，再开方',
        '平方让绝对误差较大的样本占据更高比重。最后开方，回到目标量的单位。',
        rmseEq,
        valEq(root(frac(f6(sse), '40')), f6(model.rmse)),
      ],
      [
        'MAE',
        '直接平均绝对误差',
        '把零线以下的柱子翻到上方。误差的大小被保留，正负不会相互抵消。',
        mt('MAE') + equal + frac('∑ᵢ |eᵢ|', '40'),
        valEq(frac(f6(total(abs)), '40'), f6(model.mae)),
      ],
      [
        '偏差',
        '判断整体高估或低估',
        '直接平均有符号残差。虚线是平均偏差，正负误差可能抵消，因此接近零仍可能伴随较大的 RMSE。',
        mt('Bias') + equal + frac('∑ᵢ eᵢ', '40'),
        valEq(frac(f6(total(e)), '40'), f6(model.bias)),
      ],
      [
        'R²',
        '与留出目标均值比较',
        model.r2 < 0
          ? '模型误差平方和大于均值基准，所以本次留出 R² 为负。基准只用于解释指标。'
          : '模型误差平方和小于均值基准，所以本次留出 R² 为正。基准只用于解释指标。',
        eq,
        valEq(num(1) + minus + frac(f6(sse), f6(sst)), f6(model.r2)),
      ],
    ],
    stats: [
      ['RMSE', f6(model.rmse)],
      ['R²', f4(model.r2)],
    ],
    rows: [
      ['合成目标', f6(x[j])],
      ['预测值', f6(pred[j])],
      ['残差', f6(e[j]), true],
      ['MAE', f6(model.mae)],
      ['Bias', f6(model.bias)],
    ],
    lower: '40 条留出残差',
    note: '点击切换样本 · 编号 81–120',
    hint: '拖动流程探针，保持同一条留出样本，比较不同模型的误差。',
    detail:
      '本页的 ȳ 仅表示留出目标的均值 ' +
      f6(mu) +
      '，用于定义 R²。预测使用校准集拟合的参数。此处指标描述合成实验，无法推断真实仪器的性能。',
    mini: (p) => residualPlot(p, model, n),
    draw(p, i, t) {
      const click = (k) => chooseSample(80 + k);
      if (i === 0)
        return cloud(p, x, pred, j, {
          diagonal: true,
          progress: t,
          click,
          tag: D.ids[n] + '　' + f4(pred[j]),
        });
      const a = [null, e, sq, abs, e, sq][i];
      series(p, a, {
        bars: true,
        k: j,
        tick: sampleTicks,
        click,
        reveal: t,
        ref: i === 4 ? model.bias : null,
        second: i === 5 ? x.map((v) => (v - mu) ** 2) : null,
        tag: D.ids[n] + '　' + f6(a[j]),
      });
    },
  };
};
factories.compare = (n) => {
  if (isBlind()) return blindComparison();
  if (trial === 'locked') return lockedComparison(n);
  const k = prefs.flow,
    model = flowList[k],
    cv = flowList.map((m) => m.cv),
    hold = flowList.map((m) => m.rmse),
    winner = cv.indexOf(Math.min(...cv));
  const eq = mt('E') + equal + frac('E₁ + E₂ + E₃ + E₄', '4');
  const differences = flowList.map((m) => residual(m, n));
  const folds = model.scores;
  return {
    context: '讲解回放 · 同一批次划分　/　四折分组验证　/　固定模型参数',
    part: '留出样本',
    probe: flowProbe,
    rule: eq,
    caption: '每折误差 Eᵢ 采用该折的 RMSE',
    axis: (i) =>
      [
        '四折验证 · 每折留一个批次',
        '八条流程 · 校准集交叉验证',
        '按交叉验证误差选择流程',
        '留出 RMSE 与校准误差',
        '同一留出样本的预测残差',
      ][i],
    legend: (i) => [
      [jade, ['分批误差', '四折均值', '最低误差', '留出 RMSE', '个体残差'][i]],
      ...(i === 3 ? [[blue, '交叉验证', 'dash']] : []),
      [gold, i === 0 ? '第一折' : '当前流程'],
    ],
    steps: [
      [
        '分组',
        '每次留下一个校准批次',
        '每折用 60 条拟合，在另一批 20 条上验证。PCA 和 CARS 在每折内部重新计算，避免提前使用验证信息。',
        '80 = 60 + 20',
        valEq('第一折 RMSE', f6(folds[0])),
      ],
      [
        '交叉验证',
        '先比较整条流程',
        '四折分别计算 RMSE 再取平均。每个柱子对应一条完整流程，前五条都以 PLS 回归结束。',
        eq,
        valEq(frac(f6(total(folds)), '4'), f6(model.cv)),
      ],
      [
        '选择',
        '只看校准集选流程',
        '本轮 ' +
          flowList[winner].title +
          ' 的交叉验证误差最低。先锁定选择，再查看最后两个批次上的表现。',
        'm∗ = arg min Eₘ',
        valEq('min Eₘ', f6(cv[winner])),
      ],
      [
        '留出',
        '用最后两个批次复核',
        '绿色柱是留出 RMSE，虚线是交叉验证误差。两者的差可以揭示换一批样本后误差如何变化。',
        'Δ = RMSEᴴ − E',
        valEq(f6(hold[k]) + ' − ' + f6(cv[k]), f6(hold[k] - cv[k])),
      ],
      [
        '个例',
        '固定样本，比较预测',
        '八个柱子对应同一个合成目标。切换样本，观察整体误差较低的流程是否每次都更接近目标。',
        'eᵢₘ = ŷᵢₘ − yᵢ',
        valEq(f4(model.pred[n]) + ' − ' + f4(D.y[n]), f6(differences[k])),
      ],
    ],
    stats: [
      ['四折均值', f6(cv[k])],
      ['留出 RMSE', f6(hold[k])],
    ],
    rows: [
      ['当前流程', model.title, true],
      ['合成目标', f6(D.y[n])],
      ['预测', f6(model.pred[n])],
      ['残差', f6(differences[k])],
      ['留出 R²', f4(model.r2)],
    ],
    lower: model.title + ' · 留出残差',
    note: '横轴为样本编号',
    hint: '前五项比较预处理及特征步骤，后三项都用 SNV 输入。下图可更换留出样本。',
    detail:
      '流程交叉验证每折重新训练。CARS 内部的 0.045329 用于筛选子集。原实验在已选定 15 列上做 PLS 交叉验证得到 ' +
      f6(D.pls.originalCV) +
      '。本页将选列也放进各折，得到 ' +
      f6(D.flows.pls.cv) +
      '。PCA 使用 3 个主成分和 3 个 PLS 成分，其余 PLS 模型用 5 个成分。未做超参数搜索。',
    table: table(
      ['流程', '四折均值', '留出 RMSE'],
      flowList.map((m) => [m.title, f6(m.cv), f6(m.rmse)])
    ),
    mini: (p) => residualPlot(p, model, n),
    draw(p, i, t) {
      if (i === 0)
        return series(p, folds, {
          k: 0,
          bars: true,
          reveal: t,
          tick: (j) => batchLabels[3 - j],
          ref: model.cv,
          tag: 'B004　' + f6(folds[0]),
        });
      const a = i === 4 ? differences : i === 3 ? hold : cv;
      series(p, a, {
        k,
        bars: true,
        reveal: i === 2 ? 1 : t,
        tick: (j) => flowLabels[j],
        ticks: ids(8),
        click: selectProbe,
        second: i === 3 ? cv : null,
        colors:
          i === 2
            ? ids(8).map((r) => (r === winner ? jade : 'rgba(101,237,190,' + (1 - 0.78 * t) + ')'))
            : null,
        ref: i === 2 ? cv[winner] : null,
        tag:
          i === 2
            ? '最低　' + flowList[winner].title + '　' + f6(cv[winner])
            : model.title + '　' + f6(a[k]),
      });
    },
  };
};
