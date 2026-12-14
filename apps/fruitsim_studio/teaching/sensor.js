// Align each selected launch with the horizontal axis, preserving distances in the projected plane.
let projectedEvent = 0;
function opticalPath(p, ray, i, t) {
  const { c, w, h, line, label, path, dot, box } = p;
  const a = ray.pts,
    [u, v] = a[0],
    norm = Math.hypot(u, v) || 1;
  const points = a.map(([x, y, z]) => [(x * u + y * v) / norm / 10000, z / 10000 + 40]);
  const depth = Math.max(2.1, ...points.map((r) => r[1])),
    xmin = Math.min(-1.6, ...points.map((r) => r[0])),
    xmax = Math.max(2, ...points.map((r) => r[0]));
  const B = h - 28,
    R = w > 620 ? w * 0.69 : w - 10,
    L = 14;
  const scale = Math.min((R - L - 25) / (xmax - xmin), (B - 37) / (depth + 0.2));
  const T = 37 + 0.2 * scale;
  const X = (x) => (R + L) / 2 + (x - (xmin + xmax) / 2) * scale,
    Y = (z) => T + z * scale;
  const curve = (r) =>
    ids(161).map((k) => {
      const x = lerp(xmin - 0.45, xmax + 0.45, k / 160);
      return [X(x), Y(40 - Math.sqrt(Math.max(0, r * r - x * x)))];
    });
  const skin = curve(40),
    flesh = curve(39);
  c.save();
  c.beginPath();
  c.rect(L, 24, R - L, h - 30);
  c.clip();
  path([...skin, ...flesh.slice().reverse()], '#c4b25c54', 0, [], true);
  path([...flesh, [flesh.at(-1)[0], h], [flesh[0][0], h]], '#53bc8e1e', 0, [], true);
  path(skin, '#b4ddba', 1.5);
  path(flesh, '#a3cd966e', 1, [3, 4]);
  const xy = points.map(([x, z]) => [X(x), Y(z)]);
  const count = a.length - 1,
    r = i === 0 ? 0 : i === 1 ? Math.round(count * t) : count;
  projectedEvent = r;
  path(xy, '#9fdde545', 1.6);
  const detector = Y(-0.2);
  line(X(-1), detector, X(1), detector, '#b2ddff', 5);
  line(X(0), detector, X(0), Y(0), blue, 1.4, [2, 2]);
  const [x0, y0] = xy[0],
    sx = x0 + ((y0 - 25) * points[0][0]) / (40 - points[0][1]);
  line(sx, 25, x0, y0, gold, 1.5, [3, 4]);
  if (i === 0) dot(lerp(sx, x0, t), lerp(25, y0, t), 4, gold);
  path(xy.slice(0, r + 1), jade, 2.2);
  for (let k = 0; k <= r; k += Math.ceil(a.length / 80)) dot(...xy[k], 1.7, '#c3ffed');
  dot(x0, y0, 3, jade);
  if (i > 0) dot(...xy[r], 5, gold, '#103640', 1.6);
  c.restore();
  if (i === 2) {
    const [x, y] = xy.at(-1);
    dot(x, y, 6 + t * 11, '#ffcc7614', '#ffcc76', 1.6);
    line(X(-1), detector, X(1), detector, '#b2ddff', 5);
  }
  label('探测面', X(0), 14, blue, 'center', 13);
  label('入射', x0, 14, gold, 'center', 13);
  line(L, h - 12, L + scale, h - 12, light, 2);
  label('1 mm', L + scale + 6, h - 12, light, 'left', 12);
  label('事件 ' + r + ' / ' + count, R - 6, h - 12, light, 'right', 12);
  if (w > 620) {
    const left = R + 28,
      right = w - 28,
      top = 71,
      base = h - 38;
    line(R + 5, 12, R + 5, h - 12, '#ffffff28');
    label('光子 #' + ray.id, left, 18, light, 'left', 15);
    label('权重  ' + f6(a[r][3] / 1e6), left, 44, gold, 'left', 18, 'bold');
    const weights = a.map((b, j) => [
      lerp(left, right, j / Math.max(1, count)),
      lerp(base, top, b[3] / 1e6),
    ]);
    for (let l = 0; l < 3; l++)
      line(left, lerp(top, base, l / 2), right, lerp(top, base, l / 2), grid, 1, [3, 4]);
    path(weights, '#b7dff04a', 1.3);
    path(weights.slice(0, r + 1), jade, 2);
    dot(...weights[r], 4, gold);
    label('入射', left, h - 18, light, 'left', 12);
    label('出射', right, h - 18, light, 'right', 12);
  }
}
factories.signal = () => {
  const { ring, bin, ray } = prefs,
    run = D.rings[ring].spectra,
    s = run[bin],
    rays = s.rays,
    a = rays[ray],
    n = rays.length;
  const N = s.launched_photons,
    received = s.detected_photon_count,
    sampled = s.coverage === 'sampled';
  const ringName = D.rings[ring].radius + ' mm',
    other = D.rings[1 - ring];
  const compare =
    other &&
    other.spectra.length === run.length &&
    run.every((v, i) => v.wavelength_nm === other.spectra[i].wavelength_nm);
  const coverage = sampled
    ? '抽样 ' + n + ' / ' + received
    : !n
      ? received
        ? '无已载入轨迹'
        : '零接收'
      : '全部 ' + n + ' 条';
  const weights = rays.map((b) => b.w),
    W = s.detected_weight,
    reflect = s.detected_reflectance;
  const curves = D.rings.map((r) => r.spectra.map((o) => o.detected_reflectance * 100));
  const equation = mt('Rᴅ') + equal + frac('∑ᵢ∈D wᵢ', 'N');
  const tick = (j) => run[j].wavelength_nm,
    choose = (k) => {
      prefs.bin = k;
      prefs.ray = 0;
      refresh();
    };
  const second = compare ? curves[1 - ring] : null;
  const common = {
    context: ringName + ' · ' + coverage + '　/　独立于 ML 数据',
    part: tick(bin) + ' nm',
    mode: ['下一波长　›', () => choose((bin + 1) % run.length)],
    rule: equation,
    caption: 'N 为发射总数，分子来自仪器表',
    stats: [
      ['接收数量', received + ' / ' + N],
      ['探测反射率', short(100 * reflect, 5) + '%'],
    ],
    lower: '探测反射率 (%) · 波长 (nm)',
    note: '点击波长切换',
    mini: (p) => series(p, curves[ring], { second, mini: true, k: bin, tick, click: choose }),
  };
  if (!n || a.branch === 'specular') {
    const why = n
      ? '入射镜面反射仅记录一个点，没有组织内传播段。'
      : received
        ? '没有可回放的接收轨迹。若 Run 登记了轨迹，可先在几何剖面载入。'
        : '此波长没有接收光子。';
    return {
      ...common,
      probe: n
        ? [
            '接收光子',
            rays.map((v) => '#' + v.id + (v.branch === 'specular' ? ' 镜面' : '')),
            () => ray,
            (r) => (prefs.ray = r),
          ]
        : ['波长', run.map((q) => q.wavelength_nm + ' nm'), () => bin, choose],
      axis: '探测反射率 (%)',
      legend: [[jade, ringName]],
      steps: [
        ['来源', '核对数据来源', why, 'λ (nm)', valEq('λ', tick(bin))],
        ['发射', '读取发射总数', '分母来自当前波长的仪器表。', 'N', valEq('N', N)],
        [
          '接收',
          '接收计数',
          '接收数与轨迹保存数分开统计。',
          'P = |D| / N',
          valEq(frac(received, N), short((100 * received) / N, 3) + '%'),
        ],
        [
          '权重',
          '接收总权重',
          '权重由仪器表提供，缺失路径不用于补算。',
          'Wᴅ = ∑ᵢ∈D wᵢ',
          valEq('Wᴅ', f6(W)),
        ],
        [
          '归一化',
          '计算反射率',
          '接收总权重除以实际发射数。',
          equation,
          valEq(frac(f6(W), N), short(100 * reflect, 5) + '%'),
        ],
        [
          '成谱',
          '回到光谱',
          '点击波长查看其他读数。',
          equation,
          valEq('Rᴅ', short(100 * reflect, 5) + '%'),
        ],
      ],
      rows: [
        ['接收权重', f6(W)],
        ['轨迹', n ? '镜面单点 #' + a.id : coverage],
      ],
      hint: why,
      detail: why,
      draw(p) {
        projectedEvent = 0;
        series(p, curves[ring], { k: bin, tick, click: choose });
      },
    };
  }
  return {
    ...common,
    probe: [
      '已接收光子',
      rays.map((v) => '#' + v.id + (v.branch === 'specular' ? ' 镜面' : '')),
      () => ray,
      (r) => (prefs.ray = r),
    ],
    axis: (i) =>
      [
        '入射与探测面 · 侧向投影',
        '组织内散射 · 按事件回放',
        '出射位置与剩余权重',
        '已保存的出射权重',
        sampled ? '抽样权重累积 · 非总量' : '按光子编号累积权重',
        '探测反射率 (%) · 波长 (nm)',
      ][i],
    legend: (i) =>
      i <= 2
        ? [
            [jade, '接收轨迹'],
            ['#d6c46a', '果皮', 'block'],
            [blue, '探测面'],
            [gold, '当前事件'],
          ]
        : i === 5
          ? [
              [jade, ringName],
              ...(compare ? [[blue, other.radius + ' mm', 'dash']] : []),
              [gold, '当前波长'],
            ]
          : [
              [jade, i === 3 ? '出射权重' : '累计权重'],
              [gold, '当前光子'],
            ],
    caption: 'D 为接收集合，N 为发射总数',
    steps: [
      [
        '入射',
        '从环形光源进入果皮',
        '光环照向球心，探测器位于中央。图中高亮一条最终被接收的光子轨迹，浅色轮廓标出其后续路径。',
        'w₀ = 1 − Rᶠ',
        valEq('w₀', f6(a.pts[0][3] / 1e6)),
      ],
      [
        '散射',
        '追踪光子在组织中的传播',
        '沿记录点回放散射和边界事件。金点标记当前事件，碰撞吸收会减小权重。图中的曲线为二维投影。',
        mt('w′') + equal + mt('w × ') + frac('μₛ', 'μₐ + μₛ'),
        valEq('出射权重', f6(a.w)),
      ],
      [
        '接收',
        '判定位置和方向',
        '光子从表面出射后，延长线要落在半径 1 mm 的探测面内，且与接收方向夹角不超过 30°。',
        'θₘₐₓ = arcsin(NA / n)',
        equals('arcsin(0.5 / 1)', '30°'),
      ],
      [
        '权重',
        '区分光子数量和信号强度',
        '每个柱子代表一条已保存轨迹。它们到达时的权重不同，不能直接用接收个数除以发射个数代表反射率。',
        'P = |D| / N',
        valEq(frac(received, N), short((100 * received) / N, 3) + '%'),
      ],
      sampled
        ? [
            '求和',
            '累加已保存的样本',
            '图中只累加抽样权重。仪器总量单独读取，不能由这几条轨迹直接替代。',
            'Wₛ = ∑ᵢ∈S wᵢ',
            valEq('Wₛ', f6(weights.reduce((a, b) => a + b, 0))),
          ]
        : [
            '求和',
            '汇总到达探测器的权重',
            '按光子编号依次加上出射权重。曲线终点等于探测总权重。',
            'Wᴅ = ∑ᵢ∈D wᵢ',
            valEq('Wᴅ', f6(W)),
          ],
      [
        '成谱',
        '将一个读数放回光谱',
        '总权重除以发射数，得到当前波长的探测反射率。点击下方图切换波长。',
        equation,
        valEq(frac(f6(W), N), short(100 * reflect, 5) + '%'),
      ],
    ],
    rows: [
      ['出射权重', f6(a.w)],
      ['总权重占比', W ? pct(a.w / W) : '—', true],
      ['最大深度', short(a.depth, 3) + ' mm'],
      ['果皮光程', short(a.skin, 3) + ' mm'],
      ['果肉光程', short(a.length - a.skin, 3) + ' mm'],
    ],
    note: '实线为当前组 · 点击波长切换',
    hint: '探针按光子编号切换已接收轨迹。光程按三维轨迹估算，图上仅显示投影。',
    detail:
      '种子 ' +
      D.rings[ring].seed +
      '。外半径 40 mm，果皮厚 1 mm。轨迹从组织入口记录到表面出射，投影横轴沿入口的径向方位。入射虚线为示意，未补画未记录的出射后路径。μₛ 为散射系数，碰撞吸收公式不含边界及俄轮盘事件。光程和深度由三维分段近似复算。探测平均最大深度为 ∑ wᵢdᵢ / Wᴅ ≈ ' +
      f4(s.detected_penetration_mean_mm) +
      ' mm。当前光环 instrument.csv 的 SHA-256 为 ' +
      D.rings[ring].sha +
      '。',
    table: table(
      ['波长', '接收数', '总权重', '反射率'],
      run.map((b) => [
        b.wavelength_nm,
        b.detected_photon_count,
        f4(b.detected_weight),
        short(b.detected_reflectance * 100, 5) + '%',
      ])
    ),
    draw(p, i, t) {
      projectedEvent = a.pts.length - 1;
      if (i < 3) return opticalPath(p, a, i, t);
      if (i === 5)
        return series(p, curves[ring], {
          second,
          k: bin,
          tick,
          click: choose,
          reveal: t,
          tag: tick(bin) + ' nm　' + short(100 * reflect, 5) + '%',
        });
      const vals = i === 3 ? weights : running(weights);
      series(p, vals, {
        k: ray,
        bars: i === 3,
        reveal: t,
        tick: (j) => j + 1,
        click: selectProbe,
        tag: '#' + a.id + '　' + f6(vals[ray]),
      });
    },
  };
};
