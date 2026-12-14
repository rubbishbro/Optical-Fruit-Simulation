// Teaching copy stays separate from the playback engine and the renderer.
const snvSteps = ['原始光谱', '求均值', '中心化', '标准差', '缩放', '检验'];
const carsSteps = ['第 1 轮', '第 2 轮', '第 3 轮', '第 4 轮', '第 5 轮', '第 6 轮', '选优'];
const stat = (a, v) => '<div><span>' + a + '</span><strong>' + v + '</strong></div>';
const item = (a, v, focus = false) =>
  '<div class="spread ' + (focus ? 'focus' : '') + '"><span>' + a + '</span><b>' + v + '</b></div>';
const legend = (clr, name, style = '') =>
  '<span><i class="' + style + '" style="--c:' + clr + '"></i>' + name + '</span>';
const selectedWave = () => D.wave[state.wave] + ' nm';
const bestAt = (n) =>
  D.steps.slice(0, n + 1).reduce((a, d, i) => (d.error <= D.steps[a].error ? i : a), 0);
function setupScene() {
  const sn = state.scene === 'snv';
  document.body.classList.toggle('cars', !sn);
  $('title').textContent = sn ? 'SNV 标准正态变量变换' : 'CARS 竞争性自适应重加权采样';
  $('badge').textContent = sn ? '光谱预处理' : '特征选择';
  $('context').textContent = sn
    ? '合成反射光谱　/　120 个样本　/　51 个波长'
    : 'SNV 输出　/　80 个校准样本　/　40 个留出样本';
  $('samples').hidden = !sn;
  $('choose').hidden = sn;
  $('time').max = duration();
  $('chapters').innerHTML = names()
    .map(
      (v, i) =>
        '<button data-index="' +
        i +
        '" aria-label="' +
        v +
        '">' +
        (sn ? '<b>0' + (i + 1) + '</b>' : '') +
        v +
        '</button>'
    )
    .join('');
  $('lowerTitle').textContent = sn ? '同一波长的三次读数' : '交叉验证误差 · RMSECV (Eₜ)';
  $('extra').innerHTML = sn
    ? ['原始反射率', '减去均值', '除以标准差']
        .map(
          (v, i) =>
            '<div class="mini"><div class="spread"><span>' +
            v +
            '</span><b></b></div><canvas data-mini="' +
            i +
            '" aria-label="' +
            v +
            '"></canvas></div>'
        )
        .join('')
    : '<div class="errors"><canvas id="errorPlot" aria-label="按轮次显示 RMSECV，点击定位轮次"></canvas></div><div id="best"></div>';
  $('sample').value = state.sample;
  invalidate();
}
function snvLesson(i) {
  const n = state.sample,
    mean = D.mu[n],
    scale = D.sd[n],
    x = D.x[n],
    z = D.z[n];
  const lessons = [
    [
      '选取一条光谱',
      '亮线是当前样本在 51 个波长上的反射率。SNV 对每条光谱分别计算。',
      stat('波长范围', '500–1000 nm') + stat('采样间隔', '10 nm'),
    ],
    [
      '找到光谱的平均高度',
      '把 51 个反射率相加，再除以 51。虚线标出均值，探针处的竖线表示该点与均值的距离。',
      stat(
        '读数之和',
        fmt(
          x.reduce((a, b) => a + b, 0),
          5
        )
      ) + stat('波长数', '51'),
    ],
    [
      '把均值移到零',
      '每个读数都减去同一个均值。曲线下移，两点间的差不变。镜头随之放大到零附近。',
      stat('平移前均值', fmt(mean, 5)) + stat('平移后均值', '0.00000'),
    ],
    [
      '度量光谱的起伏',
      '金色竖线表示偏差。将偏差平方求平均，再开方得到总体标准差。阴影覆盖 ±1σ。',
      stat('偏差平方和', fmt(51 * scale * scale, 6)) + stat('总体方差', fmt(scale * scale, 6)),
    ],
    [
      '以标准差为单位',
      '将中心化后的每个读数除以标准差。距均值一个标准差的点，现在对应 +1 或 −1。',
      stat('原标准差', fmt(scale, 5)) + stat('输出标准差', '1.00000'),
    ],
    [
      '核对标准化结果',
      '均值归零，总体标准差变为 1。叠加多个样本，看看哪些局部形状的差异仍然存在。',
      stat('输出最小值', fmt(Math.min(...z), 4)) + stat('输出最大值', fmt(Math.max(...z), 4)),
    ],
  ];
  const [title, story, stats] = lessons[i];
  $('phase').textContent = title;
  $('story').textContent = story;
  $('stats').innerHTML = stats;
  $('part').textContent = D.fit.includes(n) ? '校准集样本' : '留出集样本';
  $('prevS').disabled = n === 0;
  $('nextS').disabled = n === D.ids.length - 1;
  $('yTitle').textContent = [
    '原始反射率',
    '原始反射率',
    '减去均值',
    '中心化反射率',
    '缩放至标准差单位',
    '标准化值 z',
  ][i];
  $('mode').hidden = i > 0 && i < 5;
  $('mode').textContent = '多样本叠加';
  $('mode').setAttribute('aria-pressed', state.family);
  $('legend').innerHTML =
    legend('#73eed2', D.ids[n]) +
    '<span>波长 (nm)</span>' +
    (state.family && (i === 0 || i === 5) ? legend(blue, '其他样本（抽样）') : '') +
    (i === 1
      ? legend(gold, '样本均值', 'dash')
      : i === 2
        ? legend(gold, '均值线', 'dash')
        : i >= 3
          ? legend(gold, i === 3 ? '±1σ' : '±1 标准差', 'dash')
          : '');
  $('hint').textContent =
    i === 5
      ? '120 条光谱逐行标准化后，80 条用于 CARS 选波长。'
      : '点击曲线或拖动探针查数。三幅小图各用独立纵轴。';
}
function carsLesson(i) {
  const final = i === 6,
    d = D.steps[final ? D.best : i],
    k = d.current.length,
    h = d.keep.length,
    b = bestAt(Math.min(5, i));
  $('yTitle').textContent = final ? '入选波长 · 第 5 轮系数' : 'PLS 回归系数绝对值 |β|';
  $('mode').hidden = false;
  $('mode').textContent = '按系数排序';
  $('mode').setAttribute('aria-pressed', state.sorted);
  $('legend').innerHTML =
    (final
      ? legend(gold, '最终入选 15 个', 'block')
      : legend(jade, '保留 ' + h, 'block') + legend(burnt, '淘汰 ' + (k - h), 'block')) +
    '<span>' +
    (state.sorted ? '横轴为排名' : '横轴为波长 (nm)') +
    '</span>';
  $('part').textContent = final ? '回看第 5 轮' : '校准集内评估';
  $('phase').textContent = final ? '选回 15 个波长' : '从 ' + k + ' 个波长筛到 ' + h + ' 个';
  const stories = [
    '先用 51 列做分组交叉验证。再抽取 64 条拟合 PLS，按系数绝对值保留前 37 个波长。',
    '用上一轮保留的 37 个波长重新评估。再次抽样、拟合 PLS，新系数可能改变波长的重要性排序。',
    '本轮用 27 个波长评估误差。切换系数排序，观察哪些短柱落在保留下限以下，随后被淘汰。',
    '用 20 个波长评估，再保留系数较大的 15 个。它们将作为下一轮的输入，届时才能知道这 15 列的误差。',
    '这 15 个波长的交叉验证误差是目前最低值。继续筛到 11 个后，还需要在下一轮重新评估。',
    '用 11 列评估后，误差回升。本轮拟保留的 8 列尚未评估，不能把这轮的误差记在它们名下。',
    '第 5 轮误差最低。取回当时参与评估的 15 个波长。金色柱表示它们在第 5 轮的系数绝对值。',
  ];
  $('story').textContent = stories[i];
  $('stats').innerHTML =
    stat(final ? '选中轮次' : '评估列数', final ? '5 / 6' : k + ' 列') +
    stat('RMSECV', fmt(d.error, 6));
  $('hint').textContent = final
    ? '只用校准集选波长，标签是合成代理量。'
    : '误差对应本轮输入，柱高决定下轮候选。点误差图可跳转。';
  $('lowerNote').textContent = '横轴为轮次 · 越低越好';
  $('best').innerHTML =
    (final ? '六轮最低值' : '目前最低值') +
    '<strong>' +
    fmt(D.steps[b].error, 6) +
    '</strong><p>第 ' +
    (b + 1) +
    ' 轮 · ' +
    D.steps[b].current.length +
    ' 列</p>';
}
function probe() {
  const n = state.sample,
    j = state.wave,
    i = phaseIndex();
  renderFormula(i);
  $('wave').value = j;
  fill($('wave'));
  $('wave').setAttribute('aria-valuetext', selectedWave());
  $('left').disabled = j === 0;
  $('right').disabled = j === 50;
  $('nm').textContent = selectedWave();
  if (state.scene === 'snv') {
    const raw = D.x[n][j],
      v = raw - D.mu[n],
      scaled = D.z[n][j];
    $('lowerNote').textContent = selectedWave() + ' · 各图独立纵轴';
    $('numbers').innerHTML =
      item('原始值 xᵢ', fmt(raw), i === 0) +
      item('样本均值 μ', fmt(D.mu[n]), i === 1) +
      item('中心化 dᵢ', fmt(v), i === 2) +
      item('标准差 σ', fmt(D.sd[n]), i === 3) +
      item('标准化值 zᵢ', fmt(scaled, 5), i >= 4);
  } else {
    const final = i === 6,
      round = final ? D.best : i,
      d = D.steps[round],
      rank = d.rank.indexOf(j),
      shown = rank !== -1;
    const first = D.steps.findIndex((s) => !s.keep.includes(j));
    const status = final
      ? shown
        ? '最终入选'
        : '未入选'
      : !shown
        ? '第 ' + (first + 1) + ' 轮已淘汰'
        : d.keep.includes(j)
          ? i === 5
            ? '保留候选'
            : '进入下一轮'
          : '本轮淘汰';
    $('numbers').innerHTML =
      item('排序拟合样本', '64 / 80') +
      item('系数绝对值 |β|', shown ? fmt(d.coeff[j], 6) : '—') +
      item('系数排名', shown ? rank + 1 + ' / ' + d.current.length : '—') +
      item('筛选状态', status, true) +
      '<div class="equation" style="font-size:15px">' +
      (final
        ? shown && first >= D.best
          ? '虽在第 ' + (first + 1) + ' 轮筛后被移除，仍属于最优输入。'
          : '按第 5 轮输入判断是否入选。'
        : shown
          ? math(absWeight + equal + coeff + approx + num(fmt(d.coeff[j], 5)))
          : '该波长本轮未参与拟合') +
      '</div>';
  }
}
function lesson(i) {
  $('number').textContent =
    state.scene === 'snv'
      ? '步骤 0' + (i + 1) + ' / 06'
      : i === 6
        ? '最终选优'
        : '轮次 0' + (i + 1) + ' / 06';
  Array.from($('chapters').children).forEach((b, j) => b.setAttribute('aria-current', i === j));
  if (state.scene === 'snv') snvLesson(i);
  else carsLesson(i);
  probe();
}
function showModal(head, html) {
  pause();
  $('subject').textContent = head;
  $('details').innerHTML = html;
  $('modal').showModal();
  $('modal').scrollTop = 0;
}
function more() {
  showModal(
    '每轮筛选记录',
    `<p>先用当前子集计算 RMSECV，再按 PLS 系数绝对值排序。绿色行标记最终选中的输入子集。</p>
 <table><thead><tr><th>轮次</th><th>输入列数</th><th>筛后候选</th><th>RMSECV</th></tr></thead><tbody>${D.steps.map((d, j) => '<tr class="' + (j === D.best ? 'chosen' : '') + '"><td><button class="flat" data-jump="' + j + '">第 ' + (j + 1) + ' 轮</button></td><td>' + d.current.length + '</td><td>' + d.keep.length + '</td><td>' + fmt(d.error, 6) + '</td></tr>').join('')}</tbody></table>
 <h3>最终入选的 15 个波长（nm）</h3><div id="selected">${D.chosen.map((j) => '<button data-w="' + j + '">' + D.wave[j] + '</button>').join('')}</div>
 <p>点击波长可定位到最终结果。末轮筛后的 8 列没有单独评估。</p>`
  );
}
function about() {
  showModal(
    '回放说明',
    `<h3>怎样操作</h3><p>点击播放或按空格键。拖动进度条可回看任意时刻。左右方向键切换章节，勾选“逐步停顿”可在每一步结束时暂停。点击图中波长或拖动探针可查看对应数值。</p>
 <h3>机器学习 · 合成光谱</h3><p>Fruitsim · ${D.experiment} · v3 · 种子 ${D.seed}。120 条数学合成光谱包含 500 至 1000 nm 的 51 个波长。目标是合成代理量，不代表实测糖度。切换 SNV 样本仅改变观察对象，CARS 始终回放同一校准集。</p>
 <h3>计算口径</h3><p>SNV 逐行使用总体标准差，分母为 51。原程序对零标准差以 1 作除数，本批样本均有非零方差。动画中的平移、缩放与描线仅用于讲解，读数按保存值计算后舍入。</p>
 <p>项目的 CARS 实现用 80 条校准样本做分组交叉验证，按当轮输入列的折外预测计算 RMSECV。每轮抽取 64 条拟合 5 成分 PLS，按 |β| 排序，保留比例 0.72，最少 8 列。六轮后取误差最低的输入子集。此指标用于选变量，不能代替留出集表现。</p>
 <h3>扩展计算</h3><p>SG、按列标准化、PCA 和对照模型用同一份数据离线复算。流程比较采用四折分组验证，每折重新拟合模型及依赖训练集的特征步骤。参数固定，未搜索超参数。留出集只做最后对照。</p>
 <h3>探测 · 独立物理仿真</h3><p>当前来源 ${D.rings[prefs.ring].id}，共 ${D.rings[prefs.ring].spectra.length} 个波长，每点发射 ${D.rings[prefs.ring].spectra[0].launched_photons} 个光子，种子 ${D.rings[prefs.ring].seed}。总量读取仪器表，抽样只用于路径回放。无实测糖度，也未用作其余页面的合成数据。轨迹按事件顺序回放，时间为教学用时。</p>
 <h3>实验文件 SHA-256</h3><p>${D.sha}</p>`
  );
}
function exportCSV() {
  const rows = [
    'iteration,wavelength_nm,in_evaluated_subset,abs_coefficient,rank,retained_after_round,rmsecv_input,chosen_round,selected_final',
  ];
  D.steps.forEach((s, i) =>
    D.wave.forEach((w, k) =>
      rows.push(
        [
          i + 1,
          w,
          +s.current.includes(k),
          s.coeff[k] ?? '',
          s.rank.indexOf(k) + 1 || '',
          +s.keep.includes(k),
          s.error,
          +(i === D.best),
          +D.chosen.includes(k),
        ].join(',')
      )
    )
  );
  const a = document.createElement('a');
  a.href = URL.createObjectURL(
    new Blob([rows.join('\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8' })
  );
  a.download = 'cars-selection.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
}
