const modelLegend = [
  [jade, '计算值'],
  [gold, '当前项'],
];
const chooseLV = (k) => {
  prefs.lv = k;
  refresh();
};
const featureLabel = (k) => D.wave[D.chosen[k]];
const probeChosen = [
  '入选波长',
  D.chosen.map((i) => waveTick(i) + ' nm'),
  () => Math.max(0, D.chosen.indexOf(state.wave)),
  (k) => (state.wave = D.chosen[k]),
];
const modelStats = (key, n) => [
  ['预测值', f6(D.flows[key].pred[n])],
  ['合成目标', f6(D.y[n])],
];
factories.pls = (n, j) => {
  const d = D.pls,
    k = prefs.lv,
    r = Math.max(0, D.chosen.indexOf(j)),
    wave = featureLabel(r);
  const z = D.chosen.map((id) => D.z[n][id]),
    u = z.map((v, l) => (v - d.mean[l]) / d.sd[l]);
  const input = u.map((v, l) => v * d.rot[k][l]),
    t = d.t[n],
    terms = t.map((v, l) => v * d.q[l]),
    partial = running(terms, d.base);
  const eq = mt('ŷ') + equal + mt('ȳ + ') + sum('k', num(5)) + mt('tₖ qₖ');
  const tick = (i) => 'LV' + (i + 1),
    tag = tick(k) + '　' + f6(terms[k]);
  return {
    context: 'SNV → CARS 第 5 轮输入　/　15 列　/　5 个潜变量',
    probe: probeChosen,
    mode: ['潜变量 ' + (k + 1) + ' / 5　›', () => chooseLV((k + 1) % 5)],
    axis: (i) =>
      [
        '入选光谱 · 横轴为波长 (nm)',
        '标准化后 · 仅用校准统计量',
        tick(k) + ' · 各波长的投影贡献',
        '五个潜变量 · 各项预测贡献',
        '加入潜变量后的预测值',
      ][i],
    legend: modelLegend,
    rule: eq,
    caption: '基线为 80 个校准目标的均值',
    steps: [
      [
        '输入',
        '读取最终入选的 15 列',
        '按原始波长顺序排列第 5 轮评分时的输入列。选中一个波长，沿公式追踪它如何进入预测。',
        'x = z[S∗]',
        equals('x(' + wave + ')', f6(z[r])),
      ],
      [
        '缩放',
        '用校准样本缩放各列',
        'PLS 内部对 15 列重新中心化并除以样本标准差。这里跨校准样本计算，分母为 79。',
        mt('uⱼ') + equal + frac('xⱼ − μⱼ', 'sⱼ'),
        valEq(frac(f4(z[r]) + ' − (' + f4(d.mean[r]) + ')', f4(d.sd[r])), f4(u[r])),
      ],
      [
        '投影',
        '得到潜变量得分',
        'PLS 学习与目标共同变化的方向，逐次移除已解释部分。用拟合后的旋转矩阵直接投影，15 根柱相加得到一个得分。',
        mt('tₖ') + equal + sum('j', num(15)) + mt('uⱼ Rⱼₖ'),
        valEq('t' + (k + 1), f6(t[k])),
      ],
      [
        '贡献',
        '将得分转换为预测贡献',
        '每个得分乘以对应的目标载荷。这里已将目标的标准差并入载荷，柱高可直接累加到预测值。',
        'cₖ = tₖ qₖ',
        valEq(f4(t[k]) + ' × (' + f4(d.q[k]) + ')', f6(terms[k])),
      ],
      [
        '预测',
        '从均值出发，累加五项',
        '沿曲线依次加入五项贡献。最后一点是当前模型的输出，虚线为合成目标。',
        eq,
        valEq(f6(d.base) + ' + (' + f6(total(terms)) + ')', f6(partial[4])),
      ],
    ],
    stats: modelStats('pls', n),
    rows: [
      ['缩放后输入', f4(u[r])],
      ['旋转系数', f6(d.rot[k][r])],
      ['单列得分贡献', f6(input[r]), true],
      [tick(k) + ' 得分', f4(t[k])],
      ['预测残差', f6(partial[4] - D.y[n])],
    ],
    lower: '五个潜变量的预测贡献',
    note: '点击柱子切换潜变量',
    hint: '上图选择波长，下图选择潜变量。两处选择共同决定一个投影项。',
    detail:
      'R 是 PLS 回归的旋转矩阵。训练时先在缩放后的校准矩阵上取与目标协方差大的方向，再从输入与目标中减去该方向所解释的部分。回放用已拟合矩阵计算得分，q 已还原目标尺度。',
    table: table(
      ['潜变量', '得分', '载荷 q', '累积预测'],
      t.map((v, l) => [tick(l), f6(v), f6(d.q[l]), f6(partial[l])])
    ),
    mini: (p) => series(p, terms, { bars: true, mini: true, k, tick, click: chooseLV }),
    draw(p, i, v) {
      if (i <= 2)
        return series(p, [z, transform(z, u, v), input][i], {
          k: r,
          tick: featureLabel,
          bars: i === 2,
          click: selectProbe,
          reveal: i === 1 ? 1 : v,
          tag: wave + ' nm　' + f6([z[r], u[r], input[r]][i]),
        });
      if (i === 3) return series(p, terms, { bars: true, k, tick, reveal: v, click: chooseLV, tag });
      const a = [d.base, ...partial];
      series(p, a, {
        k: k + 1,
        tick: (id) => (id ? tick(id - 1) : '均值'),
        ref: D.y[n],
        domain: rangeOf([...a, D.y[n]]),
        reveal: v,
        tag: tick(k) + '　' + f6(partial[k]),
        click: (b) => chooseLV(Math.max(0, b - 1)),
      });
    },
  };
};
factories.mlr = (n, j) => {
  const { b, coef } = D.mlr,
    z = D.z[n],
    a = coef.map((v, l) => v * z[l]),
    path = running(a, b),
    pred = path.at(-1);
  const eq = mt('ŷ') + equal + mt('b + ') + sum('j', num(51)) + mt('βⱼ zⱼ');
  return {
    context: 'SNV 输出　/　51 列　/　普通最小二乘',
    probe: waves,
    axis: (i) => ['输入 · SNV 光谱', '各波长的回归系数', '每一项的预测贡献', '从截距开始的累积预测'][i],
    legend: modelLegend,
    rule: eq,
    caption: '保留正负号，逐项求和',
    steps: [
      [
        '输入',
        '保留全部光谱列',
        '这个对照模型使用全部 51 列。每个样本有 51 项输入和一个合成目标。',
        'z ∈ ℝ⁵¹',
        equals('z' + (j + 1), f6(z[j])),
      ],
      [
        '拟合',
        '最小化校准残差平方和',
        '用校准集估计一组回归系数和截距。这里展示拟合结果，波长间的相关性会影响各项系数。',
        'min ∑ᵢ∈C (yᵢ − ŷᵢ)²',
        valEq('β' + (j + 1), f6(coef[j])),
      ],
      [
        '乘积',
        '计算单个波长的贡献',
        '把当前标准化值乘以相应系数。贡献的正负由两个因子共同决定。',
        'aⱼ = βⱼ zⱼ',
        valEq(f4(coef[j]) + ' × (' + f4(z[j]) + ')', f6(a[j])),
      ],
      [
        '预测',
        '将贡献加到截距上',
        '按波长顺序依次累加，最后一点给出预测。中间值只用于观察累加过程。',
        eq,
        valEq(f4(b) + ' + (' + f4(total(a)) + ')', f6(pred)),
      ],
    ],
    stats: modelStats('mlr', n),
    rows: [
      ['截距', f6(b)],
      ['输入', f6(z[j])],
      ['系数', f6(coef[j])],
      ['单项贡献', f6(a[j]), true],
      ['累积值', f6(path[j])],
    ],
    lower: '各波长贡献',
    note: '横轴为波长 (nm)',
    hint: '同一列的系数固定，切换样本会改变该列输入和贡献。',
    detail:
      '线性模型对 80 条校准样本做普通最小二乘。SNV 的行和近似为零。为避免近零奇异值放大浮点误差，示例使用最小范数解，奇异值相对截断阈值为 10⁻¹⁰。贡献用于复核当前预测，不能作为因果解释。',
    mini: (p) => wavelength(p, a, j, { bars: true, mini: true }),
    draw: (p, i, t) =>
      wavelength(p, [z, coef, a, path][i], j, { bars: i === 1 || i === 2, reveal: t, area: i === 3 }),
  };
};
factories.svr = (n) => {
  const { support, coef, b, gamma } = D.svr,
    k = prefs.support,
    z = D.z[n],
    m = support.length;
  const dist = support.map((s) => total(z.map((v, j) => (v - D.z[s][j]) ** 2))),
    K = dist.map((d) => Math.exp(-gamma * d));
  const a = K.map((v, r) => coef[r] * v),
    path = running(a, b),
    eq = mt('ŷ') + equal + mt('b + ') + sum('i', num(m)) + mt('αᵢ Kᵢ');
  return {
    context: 'SNV 输出　/　RBF 核　/　C = 1，ε = 0.05',
    probe: [
      '支持向量',
      support.map((s, r) => 'SV ' + (r + 1)),
      () => prefs.support,
      (r) => (prefs.support = r),
    ],
    axis: (i) =>
      [
        '比较两条 SNV 光谱',
        '距离平方 · 按支持向量编号',
        '高斯核相似度',
        '有符号的支持向量贡献',
        '逐项累加后的输出',
      ][i],
    legend: (i) =>
      i === 0
        ? [
            [jade, '当前样本'],
            [blue, '支持向量', 'dash'],
          ]
        : modelLegend,
    rule: eq,
    caption: m + ' 个支持向量　·　γ = ' + f6(gamma),
    steps: [
      [
        '支持向量',
        '找到参与预测的校准行',
        '训练允许误差落在 ε 管道内。拟合后只有非零对偶系数对应的支持向量进入预测式。',
        'L = max(0, |y − ŷ| − ε)',
        valEq('L', f6(Math.max(0, Math.abs(D.y[n] - path.at(-1)) - 0.05))),
      ],
      [
        '距离',
        '计算 51 维距离平方',
        '将两条 SNV 光谱逐点相减、平方，再把 51 项相加。每根柱对应一个支持向量。',
        'dᵢ² = ∑ⱼ (zⱼ − sᵢⱼ)²',
        valEq('d²', f6(dist[k])),
      ],
      [
        '核函数',
        '把距离变成相似度',
        '距离越小，指数衰减越弱。与支持向量完全重合时，核值为 1。',
        'Kᵢ = exp(−γ dᵢ²)',
        valEq('exp(−' + f4(gamma * dist[k]) + ')', f6(K[k])),
      ],
      [
        '加权',
        '区分上调和下调',
        '把核值乘以带符号的对偶系数。相似度本身非负，贡献可以为负。',
        'aᵢ = αᵢ Kᵢ',
        valEq(f4(coef[k]) + ' × ' + f4(K[k]), f6(a[k])),
      ],
      [
        '预测',
        '叠加到模型截距上',
        '依次把所有支持向量的贡献加到截距上。曲线终点给出该样本的预测值。',
        eq,
        valEq(f4(b) + ' + (' + f4(total(a)) + ')', f6(path.at(-1))),
      ],
    ],
    stats: modelStats('svr', n),
    rows: [
      ['来源样本', D.ids[support[k]]],
      ['距离平方', f4(dist[k])],
      ['核值', f6(K[k])],
      ['对偶系数', f4(coef[k])],
      ['贡献', f6(a[k]), true],
    ],
    lower: '支持向量贡献',
    note: '横轴为支持向量序号',
    hint: '选一个校准样本作为查询，再找到它自身对应的支持向量，观察核值。',
    detail:
      'RBF 核的 γ 使用训练模块的 scale 规则，即 1 / (51 × 校准矩阵总体方差)。α 表示训练得到的有符号对偶系数。示例参数固定。',
    mini: (p) => series(p, a, { k, bars: true, mini: true, click: selectProbe }),
    draw(p, i, t) {
      if (!i) return series(p, z, { second: D.z[support[k]], tick: waveTick, reveal: t });
      series(p, [null, dist, K, a, path][i], { k, bars: i !== 4, click: selectProbe, reveal: t });
    },
  };
};
function treePath(n, k) {
  const tree = D.rf.trees[k],
    nodes = [];
  let id = 0;
  while (true) {
    const [j, b, left, right, y] = tree[id];
    if (left === -1) break;
    const v = Math.fround(D.z[n][j]),
      go = v <= b;
    nodes.push({ j, b, v, go, y });
    id = go ? left : right;
  }
  return nodes;
}
factories.rf = (n) => {
  const k = prefs.tree,
    a = D.rf.votes[n],
    nodes = treePath(n, k),
    m = nodes.length,
    avg = running(a).map((v, i) => v / (i + 1)),
    first = nodes[0];
  const eq = mt('ŷ') + equal + frac('∑ᵣ Tᵣ(z)', '150');
  return {
    context: 'SNV 输出　/　150 棵回归树　/　最大深度 8',
    probe: [
      '回归树',
      a.map((_, r) => '第 ' + (r + 1) + ' 棵'),
      () => prefs.tree,
      (r) => (prefs.tree = r),
    ],
    axis: (i) => ['分裂路径 · 逐层比较', '叶节点 · 单树预测', '各棵树的预测', '森林平均预测的变化'][i],
    legend: (i) =>
      i < 2
        ? [
            [jade, '选中分支'],
            [gold, '叶节点'],
            [blue, '其余分支'],
          ]
        : [
            [jade, '预测值'],
            [gold, '当前树'],
          ],
    rule: eq,
    caption: '每棵树对最终输出的权重相同',
    steps: [
      [
        '分裂',
        '沿阈值选择分支',
        '每棵树从校准集有放回抽样，在各层选择波长和阈值。当前样本从根开始，满足小于等于时走左支。',
        'zⱼ ≤ θ　→　左支',
        mt(f4(first.v) + (first.go ? ' ≤ ' : ' > ') + f4(first.b) + ' → ') +
          tint(mt(first.go ? '左支' : '右支')),
      ],
      [
        '叶节点',
        '读取叶内目标均值',
        '沿路径走到末端。叶节点输出训练时落入该叶的校准目标均值，重复抽中的行按次数计。',
        mt('Tᵣ') + equal + frac('∑ᵢ∈叶 yᵢ', 'n叶'),
        valEq('T' + (k + 1), f6(a[k])),
      ],
      [
        '集合',
        '并列 150 次预测',
        '点击任意位置切换树编号，再回到分裂步骤比较，同一条样本可能经过完全不同的波长和阈值。',
        'T = (T₁, …, T₁₅₀)',
        equals('树数', 150),
      ],
      [
        '平均',
        '计算所有树的平均值',
        '曲线依次纳入更多树。最后一个点是完整森林的预测，金色光标表示截至当前树的均值。',
        eq,
        valEq(frac(f4(total(a)), '150'), f6(avg.at(-1))),
      ],
    ],
    stats: modelStats('rf', n),
    rows: [
      ['根节点波长', waveTick(first.j) + ' nm'],
      ['分支判断次数', m],
      ['单树输出', f6(a[k]), true],
      ['截至此树均值', f6(avg[k])],
      ['森林均值', f6(avg.at(-1))],
    ],
    lower: '150 棵树的输出',
    note: '点击切换回归树',
    hint: '公式推导中列出本棵树的每一次判断，图中只展开当前样本的路径。',
    detail:
      '分裂比较使用模型实际接收的单精度输入。节点处数字已舍入，比较按完整精度执行。树间共享训练集，预测不一定相互独立。',
    table: table(
      ['层', 'nm', '比较', '分支'],
      nodes.map((v, i) => [
        i + 1,
        waveTick(v.j),
        f4(v.v) + (v.go ? ' ≤ ' : ' > ') + f4(v.b),
        v.go ? '左' : '右',
      ])
    ),
    mini: (p) => series(p, a, { k, mini: true, click: selectProbe }),
    draw(p, i, t) {
      if (i >= 2)
        return series(p, i === 2 ? a : avg, { k, reveal: t, click: selectProbe, ref: avg.at(-1) });
      const { w, h, dot, label, line, box } = p,
        active = i ? m : Math.round(t * m);
      const rows = w < 540 ? Math.ceil((m + 1) / 3) : m >= 6 ? 2 : 1,
        cols = Math.ceil((m + 1) / rows);
      const pos = (r) => {
        const l = Math.floor(r / cols);
        return [
          ((l % 2 ? cols - (r % cols) - 0.5 : (r % cols) + 0.5) * w) / cols,
          ((l + 0.5) * h) / rows,
        ];
      };
      for (let r = 0; r < m; r++) {
        const [x, y] = pos(r),
          [u, v] = pos(r + 1);
        const on = r < active,
          clr = on ? jade : '#53757b',
          sign = u >= x ? 1 : -1;
        if (u === x) {
          const xx = x + (((x > w / 2 ? 1 : -1) * w) / cols) * 0.43;
          p.path(
            [
              [x, y],
              [xx, y],
              [xx, v],
              [u, v],
            ],
            clr,
            2
          );
        } else {
          const mid = (x + u) / 2,
            offset = (nodes[r].go ? -1 : 1) * Math.min((h / rows) * 0.26, 30);
          p.path(
            [
              [x, y],
              [mid, y + offset],
              [u, v],
            ],
            clr,
            2
          );
          line(x, y, mid, y - offset, blue, 1.3, [2, 4]);
          dot(mid, y - offset, 3, '#385363', blue);
          if (on && w / cols > 112)
            label(
              nodes[r].go ? '左' : '右',
              mid,
              y + offset + Math.sign(offset) * 12,
              jade,
              'center',
              11
            );
        }
      }
      nodes.forEach(({ j, b, go }, r) => {
        const [x, y] = pos(r);
        dot(x, y, 6, r <= active ? jade : blue, '#14303a');
        label(waveTick(j) + ' nm', x, y - 18, light, 'center', 12);
        label((go ? '≤ ' : '> ') + f4(b), x, y + 19, r < active ? jade : light, 'center', 12);
      });
      const [x, y] = pos(m);
      box(active === m ? f6(a[k]) : '叶节点', x, y, gold, '#102732', w < 450 ? 11 : 14);
      if (i && h / rows > 79) label('叶节点', x, y + 25, gold, 'center', 12);
    },
  };
};
