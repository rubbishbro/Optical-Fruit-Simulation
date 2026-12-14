const synth = '数学合成光谱　/　120 条样本　/　51 个波长';
const rawContext = '原始反射率　/　80 条校准　/　40 条留出';
const f4 = (a) => short(a, 4),
  f6 = (a) => short(a, 6);
const transform = (a, b, t) => a.map((v, k) => lerp(v, b[k], t));
const equals = (a, b) => tex(a) + equal + tint(mt(b));
const batchLabels = ['B001', 'B002', 'B003', 'B004', 'B005', 'B006'];
factories.raw = (n, j) => {
  const x = D.x[n],
    v = x[j],
    a = D.x.map((r) => r[j]);
  return {
    context: synth,
    probe: waves,
    axis: (i) =>
      i === 0 ? '原始光谱矩阵 · 横轴为波长' : i === 1 ? '单条光谱 · 反射率' : '批次分组 · 每点一条光谱',
    legend: [
      [jade, '校准样本'],
      [blue, '留出样本'],
      [gold, '当前样本'],
    ],
    rule: 'X ∈ ℝ¹²⁰ × ⁵¹',
    caption: '一行一个样本，一列一个波长',
    steps: [
      [
        '矩阵',
        '读入光谱矩阵',
        '每个格子对应一次反射率读数。点击色块，定位到一条样本和一个波长。色块越亮，读数越高。',
        'X = [xᵢⱼ]',
        equals('x(' + (n + 1) + ', ' + (j + 1) + ')', f6(v)),
      ],
      [
        '原始光谱',
        '取出一行，保留原值',
        '沿波长方向展开当前行。Raw 流程直接传递 51 个读数，给其他预处理方法提供比较基准。',
        'x′ᵢⱼ = xᵢⱼ',
        equals('x′', '' + f6(v)),
      ],
      [
        '分批',
        '按批次组织样本',
        '六个批次各有 20 个样本，按批次整组划分，避免同一批次同时出现在校准和留出数据中。',
        'N = ∑ᵦ nᵦ',
        equals('6 × 20', 120),
      ],
      [
        '留出',
        '固定两个独立批次',
        '前四个批次用于拟合与交叉验证。最后两个批次保留到最终评估，选波长时也不能使用。',
        'C ∩ H = ∅',
        equals('80 + 40', 120),
      ],
    ],
    stats: [
      ['当前批次', D.groups[n]],
      ['样本序号', n + 1 + ' / 120'],
    ],
    rows: [
      ['波长序号', j + 1],
      ['原始反射率', f6(v), true],
      ['同列校准均值', f6(D.colMean[j])],
      ['合成目标', f6(D.y[n])],
      ['用途', splitName(n)],
    ],
    lower: '同一波长的 120 条读数',
    note: '按样本编号排列，可点击换样本',
    hint: '样本按批次留出。下图的浅色区间是最后 40 条样本。',
    detail:
      '矩阵来自数学合成实验。目标是模拟代理量，光谱与物理探测页的数据彼此独立。校准集 C 和留出集 H 按批次隔离。',
    mini: (p) => series(p, a, { mini: true, k: n, click: chooseSample, shade: [80, 119] }),
    draw(p, i, t) {
      if (i === 1) return wavelength(p, x, j, { reveal: t, color: n < 80 ? jade : blue });
      const { w, h, c, line, label, box, dot } = p,
        L = 52,
        W = w - 75,
        T = 30,
        H = h - 60;
      const byWave = i === 0;
      if (byWave) {
        const cw = W / 51,
          ch = H / 120;
        D.x.forEach((row, k) =>
          row.forEach((v, b) => {
            if (b / 51 > t && k !== n) return;
            const u = clip((v - 0.6) / 0.32);
            c.fillStyle = 'hsl(' + (k < 80 ? 165 : 203) + ' 57% ' + (12 + u * 70) + '%)';
            c.fillRect(L + b * cw, T + k * ch, cw + 0.45, ch + 0.5);
          })
        );
        for (let b = 0; b < 6; b++)
          label('B00' + (b + 1), L - 7, T + (H * (b + 0.5)) / 6, light, 'right', 12);
        for (let b = 0; b <= 5; b++) label(500 + b * 100, L + (b * 10 + 0.5) * cw, h - 14);
        const xp = L + (j + 0.5) * cw,
          yp = T + (n + 0.5) * ch;
        line(L, yp, L + W, yp, gold, 2);
        line(xp, T, xp, T + H, gold, 1.4);
        dot(xp, yp, 4, gold, '#193f44');
        box(D.ids[n] + '　' + D.wave[j] + ' nm　' + f4(v), xp, 13, '#dafbf0');
        targets.plot = (a, b) => {
          chooseSample(clip(Math.floor((b - T) / ch), 0, 119));
          selectProbe((a - L) / cw - 0.5);
        };
      } else {
        const cw = W / 6,
          ch = H / 5;
        for (let b = 0; b < 6; b++) {
          const offset = L + cw * b;
          label(batchLabels[b], offset + cw / 2, h - 14, light, 'center', w < 500 ? 11 : 14);
          for (let r = 0; r < 20; r++) {
            const idx = b * 20 + r,
              xx = offset + cw * (0.2 + 0.2 * (r % 4)),
              yy = T + ch * (0.5 + Math.floor(r / 4));
            const active = i === 3 ? b < 4 || r / 20 < t : idx / 120 < t;
            dot(
              xx,
              yy,
              Math.min(cw * 0.074, ch * 0.33),
              idx === n ? gold : active ? (b >= 4 ? blue : jade) : '#42616c'
            );
          }
        }
        line(L + 4 * cw, T, L + 4 * cw, T + H, gold, 1.2, [3, 5]);
        label('校准集 · 80', L + W / 3, 14, jade);
        label('留出 · 40', L + (W * 5) / 6, 14, blue);
        targets.plot = (x, y) => {
          const b = clip(Math.floor((x - L) / cw), 0, 5);
          chooseSample(
            20 * b +
              4 * clip(Math.floor((y - T) / ch), 0, 4) +
              clip(Math.round(((x - L) / cw - b - 0.2) * 5), 0, 3)
          );
        };
      }
    },
  };
};
factories.standard = (n, j) => {
  const col = D.x.map((row) => row[j]),
    m = D.colMean[j],
    s = D.colSd[j],
    v = col[n],
    a = col.map((x) => x - m),
    b = a.map((x) => x / s);
  const eq = mt('uᵢⱼ') + equal + frac('xᵢⱼ − μⱼ', 'σⱼ');
  return {
    context: rawContext,
    probe: waves,
    axis: (i) => ['反射率 · 横轴为样本编号', '列均值 · 仅用校准集', '中心化读数', '按列标准化值'][i],
    legend: [
      [jade, '校准集'],
      [blue, '留出集'],
      [gold, '选中样本'],
    ],
    rule: eq,
    caption: '固定波长，跨样本计算',
    steps: [
      [
        '取一列',
        '固定一个波长',
        '沿列读取 120 个样本在同一波长的反射率。SNV 沿行计算，两者用到的读数范围不同。',
        'xⱼ = X[:, j]',
        equals('xᵢⱼ', f6(v)),
      ],
      [
        '均值',
        '从校准集估计中心',
        '只用前 80 条样本求该列均值。阴影区域中的留出样本不参与估计。',
        mu + mt('ⱼ') + equal + frac('∑ᵢ∈C xᵢⱼ', '80'),
        valEq(frac(f6(m * 80), '80'), f6(m)),
      ],
      [
        '中心化',
        '减去同一个列均值',
        '整列同时移动，校准读数的均值变为 0。留出部分的均值未必为 0。',
        'dᵢⱼ = xᵢⱼ − μⱼ',
        valEq(f6(v) + ' − ' + f6(m), f6(v - m)),
      ],
      [
        '缩放',
        '除以校准集总体标准差',
        '用同一组参数变换全部样本。校准集这一列的方差变为 1。切换波长，观察均值和标准差如何改变。',
        eq,
        valEq(frac(f6(v - m), f6(s)), f4(b[n])),
      ],
    ],
    stats: [
      ['列均值 μⱼ', f6(m)],
      ['列标准差 σⱼ', f6(s)],
    ],
    rows: [
      ['原始值', f6(v)],
      ['中心化', f6(a[n])],
      ['标准化值', f4(b[n]), true],
      ['拟合样本', 80],
      ['当前批次', D.groups[n]],
    ],
    lower: '当前样本 · 各列标准化值',
    note: '横轴为波长 (nm)',
    hint: '点击主图切换样本，点击下图切换波长。',
    detail: 'σⱼ² = ∑ᵢ∈C (xᵢⱼ − μⱼ)² / 80。本页采用训练模块中的 StandardScaler，所有列均有非零方差。',
    draw(p, i, t) {
      const values = i < 2 ? col : i === 2 ? transform(col, a, t) : transform(a, b, t);
      series(p, values, {
        k: n,
        shade: [80, 119],
        ref: i === 1 ? m : i === 2 ? m * (1 - t) : i === 3 ? 0 : null,
        colors: col.map((_, k) => (k < 80 ? jade : blue)),
        click: chooseSample,
        reveal: i === 0 ? t : 1,
        tag: D.ids[n] + '　' + f4(values[n]),
      });
    },
    mini: (p) =>
      wavelength(
        p,
        D.x[n].map((v, k) => (v - D.colMean[k]) / D.colSd[k]),
        j,
        { mini: true }
      ),
  };
};
factories.sg = (n, j) => {
  const deriv = prefs.derivative,
    x = D.x[n],
    a = (deriv ? D.diff : D.sg)[n],
    start = clip(j - 4, 0, 42),
    pos = j - start,
    w = D.weights[+deriv][pos];
  const local = x.slice(start, start + 9),
    terms = w.map((v, i) => v * local[i]),
    fitted = D.weights[0].map((row) => total(row.map((v, k) => v * local[k])));
  const eq = mt(deriv ? 'gⱼ' : 'x̃ⱼ') + equal + sum('k', num(9)) + mt('hⱼₖ xₖ');
  return {
    context: rawContext,
    probe: waves,
    mode: [
      deriv ? '切回平滑' : '查看一阶导数',
      () => {
        prefs.derivative = !deriv;
        refresh();
      },
      deriv,
    ],
    axis: (i) =>
      [
        '反射率 · 滑动窗口',
        '窗口内二次拟合',
        '九个位置的滤波权重',
        '各点对输出的贡献',
        deriv ? '一阶导数 · 每采样间隔' : '平滑后的反射率',
      ][i],
    legend: (i) => [
      [jade, ['反射率', '拟合值', '滤波权重', '乘积', deriv ? '局部斜率' : '平滑值'][i]],
      ...(i === 1 || (i === 4 && !deriv) ? [[blue, '原始曲线', 'dash']] : []),
      [gold, '探针位置'],
    ],
    rule: eq,
    caption: '9 点窗口　·　二次多项式',
    steps: [
      [
        '取窗口',
        '选取相邻的 9 个读数',
        '沿波长轴滑动窗口。到达两端时保持完整窗口，改在窗口内对应的位置求值。',
        'tₖ = k − 5',
        equals('t' + (pos + 1), pos - 4),
      ],
      [
        '拟合',
        '拟合局部抛物线',
        '在这 9 个点上做最小二乘拟合。横轴以窗口中心为原点，每一步对应 10 nm。',
        'p(t) = a + bt + ct²',
        valEq('p(' + (pos - 4) + ')', f6(fitted[pos])),
      ],
      [
        '权重',
        '把拟合写成一组权重',
        '在固定网格上，取拟合值或导数都等价于加权求和。负权重会抵消部分邻点的贡献。',
        deriv ? 'p′(t) = b + 2ct' : 'hᵀ = vᵀ(AᵀA)⁻¹Aᵀ',
        valEq('∑ hⱼₖ', short(total(w), 3)),
      ],
      [
        '加权',
        '逐点相乘再累加',
        '每个柱子是一个权重与对应反射率的乘积。点击下方曲线可以移动整个窗口。',
        'cₖ = hⱼₖ xₖ',
        valEq(f4(w[pos]) + ' × ' + f4(x[j]), f6(terms[pos])),
      ],
      [
        '输出',
        deriv ? '读取局部斜率' : '拼接平滑光谱',
        deriv
          ? '斜率以一个采样间隔为单位。换算成每纳米的变化率还要除以 10。'
          : '依次计算 51 个窗口的拟合值。虚线保留原始反射率，比较平滑前后的局部形状。',
        eq,
        valEq('∑ cₖ', f6(a[j])),
      ],
    ],
    stats: [
      ['窗口起点', D.wave[start] + ' nm'],
      ['窗口终点', D.wave[start + 8] + ' nm'],
    ],
    rows: [
      ['原始反射率', f6(x[j])],
      ['窗口位置', pos + 1 + ' / 9'],
      ['对应权重', f6(w[pos])],
      ['平滑值', f6(D.sg[n][j]), !deriv],
      ['一阶导数', f6(D.diff[n][j]), deriv],
    ],
    lower: '完整光谱 · 当前窗口',
    note: '横轴为波长 (nm)',
    hint: '试试 500 nm 的边缘窗口，再切换平滑和求导。',
    detail:
      '设计矩阵 A 每行是 (1, tₖ, tₖ²)。平滑时 v = (1,t,t²)，求导时 v = (0,1,2t)。这里 k 是局部编号。与项目相同，端点使用窗口内多项式插值。',
    table: table(
      ['nm', '反射率', '权重', '乘积'],
      w.map((v, i) => [D.wave[start + i], f6(local[i]), f6(v), f6(terms[i])])
    ),
    mini: (p) => wavelength(p, x, j, { mini: true, shade: [start, start + 8] }),
    draw(p, i, t) {
      if (i === 0) {
        const b = Math.round(lerp(start < 21 ? 42 : 0, start, t));
        return wavelength(p, x, j, { shade: [b, b + 8] });
      }
      if (i === 4) return wavelength(p, a, j, { second: deriv ? null : x, reveal: t, area: deriv });
      const vals = [null, fitted, w, terms][i];
      const opt = {
        tick: (k) => D.wave[start + k],
        k: pos,
        bars: i > 1,
        second: i === 1 ? local : null,
        reveal: t,
        tag: D.wave[j] + ' nm　' + f6(vals[pos]),
      };
      const g = series(p, vals, opt);
      if (i === 1) {
        const u = ids(97)
          .map((k) => (8 * k) / 96)
          .filter((x) => x <= 8 * t);
        const quadratic = (v) =>
          fitted[4] +
          ((v - 4) * (fitted[5] - fitted[3])) / 2 +
          ((v - 4) ** 2 * (fitted[5] + fitted[3] - 2 * fitted[4])) / 2;
        p.path(
          u.map((v) => [g.X(v), g.y(quadratic(v))]),
          jade,
          2
        );
      }
      if (i === 1)
        local.forEach((v, k) => {
          p.line(g.X(k), g.y(v), g.X(k), g.y(fitted[k]), gold, 1.2);
          p.dot(g.X(k), g.y(v), 3, blue);
        });
    },
  };
};
factories.pca = (n, j) => {
  const k = prefs.pc,
    other = (k + 1) % 3,
    pc = 'PC' + (k + 1),
    alt = 'PC' + (other + 1);
  const z = D.z[n],
    center = z.map((v, i) => v - D.zMean[i]),
    load = D.load[k],
    parts = center.map((v, i) => v * load[i]),
    score = D.pc[n][k];
  const colors = D.ids.map((_, r) => (r === n ? gold : r < 80 ? jade : blue));
  const eq = mt('tᵢₖ') + equal + sum('j', num(51)) + mt('cᵢⱼ pⱼₖ');
  return {
    context: 'SNV 输出　/　仅用 80 条校准样本拟合　/　3 个主成分',
    probe: waves,
    mode: [
      '切换到 ' + alt,
      () => {
        prefs.pc = other;
        refresh();
      },
    ],
    axis: (i) =>
      [
        'SNV · 按列中心化',
        pc + ' 载荷 · 横轴为波长',
        pc + ' · 各波长得分贡献',
        pc + ' × ' + alt + ' 得分图',
        '解释方差比例 (%)',
      ][i],
    legend: (i) =>
      i === 3
        ? [
            [jade, '校准集'],
            [blue, '留出集'],
            [gold, '当前样本'],
          ]
        : [
            [jade, ['中心化光谱', '载荷', '得分贡献', '', '解释方差'][i]],
            [gold, '当前项'],
          ],
    rule: eq,
    caption: pc + '　·　中心化光谱与载荷的内积',
    steps: [
      [
        '中心化',
        '逐列减去校准均值',
        '输入为 SNV 输出。沿每列减去校准集的均值，PCA 和 CARS 分别从此处出发。',
        'cᵢⱼ = zᵢⱼ − μⱼ',
        valEq(f4(z[j]) + ' − (' + f4(D.zMean[j]) + ')', f4(center[j])),
      ],
      [
        '载荷',
        '寻找方差最大的方向',
        '用 80 行中心化数据确定互相正交的轴。曲线的每个值表示一个波长在当前方向上的分量。',
        'CᵀC pₖ = λₖ pₖ',
        valEq('p(' + D.wave[j] + ', ' + pc + ')', f6(load[j])),
      ],
      [
        '内积',
        '累加波长贡献',
        '将各列的中心化值与载荷逐点相乘，保留正负号，再把 51 个贡献相加。',
        'aⱼ = cᵢⱼ pⱼₖ',
        valEq(f4(center[j]) + ' × (' + f4(load[j]) + ')', f6(parts[j])),
      ],
      [
        '投影',
        '把样本投影到得分平面',
        '一个点表示一条样本。横轴是 ' +
          pc +
          '，纵轴是 ' +
          alt +
          '。点击任意一点查看该样本如何得到横坐标。',
        eq,
        valEq('∑ aⱼ', f6(score)),
      ],
      [
        '方差',
        '检查保留的信息量',
        '每根柱表示该方向占总方差的比例。三个方向只解释约 28% 的方差，其余方向仍含有变化。',
        mt('ρₖ') + equal + frac('λₖ', '∑ᵣ λᵣ'),
        valEq('ρ' + (k + 1), pct(D.var[k])),
      ],
    ],
    stats: [
      [pc + ' 得分', f4(score)],
      ['累计前三项', pct(total(D.var))],
    ],
    rows: [
      ['SNV 输入', f4(z[j])],
      ['中心化', f4(center[j])],
      [pc + ' 载荷', f6(load[j])],
      ['得分贡献', f6(parts[j]), true],
      ['解释方差', pct(D.var[k])],
    ],
    lower: pc + ' · 载荷曲线',
    note: '点击波长查看单项贡献',
    hint: '切换主成分会同时改变载荷、得分与解释方差。',
    detail:
      'C 仅包含校准行。λ 是 CᵀC 的特征值，分母包含全部方向。方差比例不等同于预测准确率。PCA 流程未经过 CARS。',
    mini: (p) => wavelength(p, load, j, { mini: true }),
    draw(p, i, t) {
      if (i === 3)
        return cloud(
          p,
          D.pc.map((v) => v[k]),
          D.pc.map((v) => v[other]),
          n,
          {
            colors,
            progress: t,
            click: chooseSample,
            tag: D.ids[n] + '　' + f4(score) + ' , ' + f4(D.pc[n][other]),
          }
        );
      if (i === 4)
        return series(
          p,
          D.var.map((v) => 100 * v),
          {
            tick: (r) => 'PC' + (r + 1),
            k,
            bars: true,
            reveal: t,
            tag: pc + '　' + pct(D.var[k]),
            click: (r) => {
              prefs.pc = r;
              refresh();
            },
          }
        );
      wavelength(p, [transform(z, center, t), load, parts][i], j, {
        bars: i === 2,
        reveal: i ? t : 1,
        second: i === 0 ? z : null,
      });
    },
  };
};
