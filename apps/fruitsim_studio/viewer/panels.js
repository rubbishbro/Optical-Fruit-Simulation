import { $, tell, html, round, pc, rows, metrics, rule, tone } from './ui.js';
import { position, distance, eventLabel } from './analysis.js';
export function createPanels(model, currentMap, isPlaying) {
  const { s, db, run, ring, radius, ray, wave, last } = model;
  const toggle = (k, label) =>
    '<label class="toggle"><input type="checkbox" data-option="' +
    k +
    '" ' +
    (s[k] ? 'checked' : '') +
    '>' +
    label +
    '</label>';
  const slider = (k, name, min, max, step, unit) =>
    '<div class="between field">' +
    name +
    '<strong id="v' +
    k +
    '">' +
    s[k] +
    unit +
    '</strong></div><input type="range" aria-label="' +
    name +
    '" data-option="' +
    k +
    '" min="' +
    min +
    '" max="' +
    max +
    '" step="' +
    step +
    '" value="' +
    s[k] +
    '">';
  const parts = {
    apple: [
      '果实',
      'Blender 苹果',
      '原始果形保留顶部凹陷和外轮廓。红色表皮与斑点只用于展示，不参与光学计算。',
    ],
    light: [
      '灯具',
      '环形照明',
      '12 组灯具沿圆周分布。黄色虚线表示照明方向。物理实验采用连续环形光源。',
    ],
    sensor: ['探测器', '中央探测器', '玻璃面与外壳来自原始装置。物理实验使用半径 1 mm 的圆形接收面。'],
  };
  function visibleCells() {
    const map = currentMap();
    return map.list.filter(
      (v) =>
        v.value >= (map.peak * s.threshold) / 100 &&
        (!s.slice || Math.abs(v.center[1] - 40 + s.depth) < 0.25)
    ).length;
  }
  function voxelSummary(count) {
    const map = currentMap();
    return count
      ? rows([
          ['体素峰值', round(map.peak, 5) + ' mm'],
          ['加权平均光程', round(map.sum / map.weight) + ' mm'],
        ])
      : '<p>无匹配体素，请降低阈值或移动切片。</p>';
  }
  function voxelTag(count) {
    return '<small>0.5 mm 体素　·　' + count + ' 个可见</small>';
  }
  function showPanels() {
    const data = run(),
      r = ray(),
      name = parts[s.part],
      mode = s.mode;
    const physical = mode !== 'rig';
    $('switch').hidden = !physical;
    $('go').hidden = physical;
    $('transport').hidden = mode !== 'photon' || !last();
    $('stage').classList.toggle('movie', mode === 'photon' && !!last());
    tell(
      'heading',
      {
        rig: '环形照明与中央探测',
        section: '双层球与探测几何',
        photon: '接收光子 · 三维轨迹',
        density: '接收信号的空间分布',
      }[mode]
    );
    tell('chip', physical ? '物理仿真' : '装置示意');
    tell(
      'sub',
      physical
        ? (db.rings.length === 1 ? ring().id + '　/　' : '') +
            ring().backend.toUpperCase() +
            '　/　' +
            wave() +
            ' nm　/　发射 ' +
            data.launched_photons.toLocaleString('en-US') +
            '　/　' +
            {
              sampled: '抽样 ' + data.rays.length + ' / ' + data.detected_photon_count,
              full: '完整轨迹',
              zero: '零接收',
              missing: $('loadTraces').hidden ? '无轨迹' : '轨迹待载入',
            }[data.coverage]
        : 'Blender 原始装置　/　12 组灯具　/　可旋转、缩放与分解'
    );
    let setup = '',
      reading = '',
      tip = '',
      key = '',
      tag = '';
    const unavailable =
      physical &&
      (!ring().compatible ||
        ((mode === 'photon' || mode === 'density') && !r) ||
        (mode === 'density' && !currentMap().list.length));
    $('empty').hidden = !unavailable;
    $('stage').classList.toggle('unavailable', unavailable);
    html(
      'ringList',
      db.rings.map((a, i) => '<button data-ring="' + i + '">' + a.radius + ' mm</button>').join('')
    );
    if (mode === 'rig') {
      tag = '<b>实验装置</b><small>展示模型 · 非测量几何</small>';
      key = tone('#ffa456', '入射方向') + tone('#3ecaca', '探测面');
      setup =
        '<h2>装置部件</h2><div class="choices">' +
        Object.entries(parts)
          .map(
            ([k, [title]]) =>
              '<button data-part="' +
              k +
              '" aria-pressed="' +
              (s.part === k) +
              '" class="' +
              (s.part === k ? 'select' : '') +
              '">' +
              title +
              '</button>'
          )
          .join('') +
        '</div><p>' +
        name[2] +
        '</p>' +
        slider('offset', '分解距离', 0, 28, 1, '') +
        toggle('guides', '显示入射方向');
      reading =
        '<h2>当前部件 · ' +
        name[1] +
        '</h2>' +
        rows(
          s.part === 'apple'
            ? [
                ['网格顶点', '2,048'],
                ['果形', '非规则苹果'],
                ['材质', '程序化果皮'],
                ['几何来源', 'Blender'],
              ]
            : s.part === 'light'
              ? [
                  ['灯具数量', '12 组'],
                  ['相邻夹角', '30°'],
                  ['结构', '灯壳 + 发光面'],
                  ['光轴', '朝向果心'],
                ]
              : [
                  ['结构', '玻璃 + 外壳'],
                  ['相对位置', '果实下方'],
                  ['接收方向', '朝向果实'],
                  ['装置用途', '接收反射光'],
                ]
        ) +
        '<button id="focus" style="margin-top:14px">聚焦所选部件</button>';
      tip = '点击模型上的部件查看说明。下方光谱来自独立的双层球实验，选择波长可在物理视图中继续观察。';
    } else {
      const basic = metrics([
        ['探测反射率', pc(data.detected_reflectance, 5)],
        ['接收光子数', data.detected_photon_count + ' / ' + data.launched_photons],
      ]);
      tag = '<b>' + wave() + ' nm　·　' + radius() + ' mm</b>';
      if (unavailable) {
        const msg = !ring().compatible
          ? '当前装置不支持此三维几何'
          : data.coverage === 'zero'
            ? '此波长没有接收光子'
            : !r
              ? $('loadTraces').hidden
                ? '此波长未保存接收轨迹'
                : '请先载入接收轨迹'
              : '没有可积分的传播段';
        tell('empty', msg);
        setup = '<h2>仪器读数</h2>' + basic;
        reading = rows([
          ['接收总权重', round(data.detected_weight, 6)],
          ['保存轨迹', data.rays.length + ' 条'],
        ]);
        tip = '仍可切换波长并核对仪器表。';
      } else if (mode === 'section') {
        tag += '<small>纵向半剖 · 等比例</small>';
        key =
          tone('#e87844', '果皮') +
          tone('#ffdc97', '果肉') +
          tone('#ffbd51', '光环') +
          tone('#64e5ff', '探测面');
        setup =
          '<h2>生效参数</h2>' +
          rows([
            ['果实外半径', '40 mm'],
            ['果皮厚度', '1 mm'],
            ['光环宽度', '0.5 mm'],
            ['光环半径', radius() + ' mm', true],
            ['探测面半径', '1 mm'],
            ['接收半角', '30°'],
          ]) +
          toggle('close', '放大入射与探测区域');
        reading =
          '<h2>探测读数</h2>' +
          basic +
          rule(
            'R<sub>D</sub> = ∑ wᵢ / N',
            round(data.detected_weight, 6) +
              ' ÷ ' +
              data.launched_photons +
              ' ≈ ' +
              pc(data.detected_reflectance, 5)
          ) +
          rows([
            [
              '仪器平均最大深度',
              data.detected_weight ? round(data.detected_penetration_mean_mm) + ' mm' : '—',
            ],
            ['果皮光程占比', data.weighted_mean_total_path_mm ? pc(data.skin_path_fraction) : '—'],
          ]);
        tip = '为方便观察，将受光面旋转至上方。黄色线段按光环中线指向球心，只画到首次入射处。';
      } else if (mode === 'photon') {
        tag += '<small>光子 #' + r.id + '　·　出射权重 ' + round(r.w, 5) + '</small>';
        key =
          tone('#ffba70', '果皮段') +
          tone('#4beac9', '果肉段') +
          tone('#64e5ff', '探测面') +
          tone('#fff6be', '当前事件');
        setup =
          '<h2>已接收光子</h2><div class="control"><button id="prevRay" aria-label="上一条轨迹" ' +
          (s.ray ? '' : 'disabled') +
          '>‹</button><select id="ray" aria-label="选择光子">' +
          data.rays
            .map(
              (p, i) =>
                '<option value="' +
                i +
                '" ' +
                (s.ray === i ? 'selected' : '') +
                '>#' +
                p.id +
                (p.branch === 'specular' ? ' 镜面' : '') +
                '　·　' +
                (i + 1) +
                ' / ' +
                data.rays.length +
                '</option>'
            )
            .join('') +
          '</select><button id="nextRay" aria-label="下一条轨迹" ' +
          (s.ray === data.rays.length - 1 ? 'disabled' : '') +
          '>›</button></div>' +
          toggle('others', '叠加同波长的已保存轨迹') +
          basic;
        reading =
          '<h2>光子 #' +
          r.id +
          ' · 事件读数</h2><div id="event"></div>' +
          rows([
            ['最大穿透深度', round(r.depth) + ' mm'],
            ['果皮 / 果肉光程', round(r.skin) + ' / ' + round(r.length - r.skin) + ' mm'],
            ['对接收权重的贡献', data.detected_weight ? pc(r.w / data.detected_weight) : '—', true],
          ]) +
          '<button id="sync" style="margin-top:12px">同步查看二维投影　↗</button>';
        tip = !last()
          ? '入射镜面分支只有一个记录点，没有内部传播段。'
          : '两层网格标记外表面与果皮内界面。轨迹从入射点记录到表面出射，接收后的路径未记录。';
      } else {
        const map = currentMap(),
          count = visibleCells();
        key = '低 <i class="ramp"></i> 高 <span>加权光程 · 对数色阶</span>';
        tag += voxelTag(count);
        setup =
          '<h2>接收轨迹的加权光程</h2>' +
          slider('threshold', '最低强度 · 相对峰值', 0, 100, 1, '%') +
          toggle('slice', '仅看水平切片') +
          (s.slice
            ? slider(
                'depth',
                '距顶面轴向距离',
                0.25,
                Math.max(...map.list.map((v) => 40 - v.center[1])),
                0.5,
                ' mm'
              )
            : '') +
          '<div id="cell">' +
          voxelSummary(count) +
          '</div>';
        const peak = Math.max(...map.bins);
        reading =
          '<h2>按最大穿透深度分组</h2><p class="small">各组占已保存权重的比例 · 分界单位 mm</p><div id="bins">' +
          map.bins
            .map(
              (v, i) =>
                '<i title="' +
                i +
                ' mm 组　' +
                pc(v) +
                '" style="height:' +
                (100 * v) / peak +
                '%"><small>' +
                i +
                (i === 7 ? '+' : '') +
                '</small></i>'
            )
            .join('') +
          '</div>' +
          rows([
            ['深度 ≥ 3 mm', pc(map.bins.slice(3).reduce((a, b) => a + b, 0)), true],
            [
              '仪器平均最大深度',
              data.detected_weight ? round(data.detected_penetration_mean_mm) + ' mm' : '—',
            ],
          ]);
        tip =
          '点击体素读数。每个体素累计出射权重与段内光程的乘积。该图描述接收路径分布，未经吸收扰动验证。';
      }
    }
    if (physical && data.coverage === 'sampled')
      setup =
        '<p class="sampled">抽样 ' +
        data.rays.length +
        ' / ' +
        data.detected_photon_count +
        ' 条。路径统计仅含已保存样本，反射率取自完整仪器表。</p>' +
        setup;
    html('setup', setup);
    html('reading', reading);
    tell('tip', tip);
    html('tag', tag);
    html('key', key);
    for (const b of document.querySelectorAll('[data-ring]'))
      b.setAttribute('aria-pressed', +b.dataset.ring === s.ring);
    if (mode === 'photon' && !unavailable) drawEvent();
    tell('chartHeading', '探测反射率 (%) · ' + (ring().compatible ? '双层球' : '仪器表'));
    html(
      'legend',
      db.rings.map((r, i) => tone(i ? '#648cc0' : '#007b63', r.radius + ' mm')).join('　') +
        '　' +
        wave() +
        ' nm'
    );
    html(
      'waveList',
      ring()
        .spectra.map(
          (q, k) =>
            '<button data-bin="' +
            k +
            '" aria-label="' +
            q.wavelength_nm +
            ' 纳米" aria-pressed="' +
            (s.bin === k) +
            '">' +
            q.wavelength_nm +
            '</button>'
        )
        .join('')
    );
  }
  function drawEvent() {
    if (!ray() || !$('event')) return;
    const total = last(),
      i = s.index,
      p = ray().pts[i],
      d = 40 - distance(position(p));
    tell('clock', '事件 ' + i + ' / ' + total);
    tell('play', isPlaying() ? 'Ⅱ 暂停' : i === total ? '↻ 重播' : '▶ 播放');
    $('progress').max = total;
    $('progress').value = i;
    $('back').disabled = !i;
    $('forward').disabled = i === total;
    html(
      'event',
      rows([
        [
          '当前区域',
          !total
            ? '镜面反射 · 外部'
            : (i === 0 ? '入射 · ' : i === total ? '表面出射 · ' : '') + eventLabel(p),
        ],
        ['径向深度', round(Math.max(d, 0)) + ' mm'],
        ['当前权重', round(p[3] / 1e6, 6), true],
      ])
    );
  }

  return { showPanels, drawEvent, visibleCells, voxelSummary, voxelTag };
}
