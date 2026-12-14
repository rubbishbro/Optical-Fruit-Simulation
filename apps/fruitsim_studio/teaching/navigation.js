// The two layouts share one catalog and one set of buttons.
const stages = [
  {
    name: '信号来源',
    lessons: [{ key: 'signal', short: '传感器', title: '传感器的信号来源', badge: '物理仿真' }],
  },
  {
    name: '数据准备',
    lessons: [{ key: 'raw', short: '光谱与批次', title: '原始光谱与批次划分', badge: '数据检查' }],
  },
  {
    name: '光谱预处理',
    lessons: [
      { key: 'standard', short: '列标准化', title: '按波长标准化', badge: '光谱预处理' },
      { key: 'sg', short: 'SG', title: 'SG 局部多项式拟合', badge: '光谱预处理' },
      { key: 'snv', short: 'SNV', title: 'SNV 标准化' },
    ],
  },
  {
    name: '特征工程',
    lessons: [
      { key: 'pca', short: 'PCA', title: 'PCA 主成分投影', badge: '特征提取' },
      { key: 'cars', short: 'CARS', title: 'CARS 波长筛选' },
    ],
  },
  {
    name: '回归建模',
    lessons: [
      { key: 'pls', short: 'PLSR', title: 'PLSR 偏最小二乘回归', badge: '回归模型' },
      { key: 'mlr', short: 'MLR', title: 'MLR 多元线性回归', badge: '回归模型' },
      { key: 'svr', short: 'SVR', title: 'SVR 支持向量回归', badge: '回归模型' },
      { key: 'rf', short: 'RF', title: 'RF 随机森林回归', badge: '回归模型' },
    ],
  },
  {
    name: '评估与对比',
    lessons: [
      { key: 'compare', short: '流程对比', title: '八条建模流程对比', badge: '结果分析' },
      { key: 'metrics', short: '留出评估', title: '预测误差与留出评估', badge: '结果分析' },
    ],
  },
];
const catalog = new Map(
  stages.flatMap(({ lessons }, stage) => lessons.map((l) => [l.key, { ...l, stage }]))
);
const fromHash = () => (catalog.has(location.hash.slice(1)) ? location.hash.slice(1) : 'sg');
const titleOf = () => catalog.get(state.scene);

const courseNav = (() => {
  const nav = $('lessonNav'),
    panel = $('coursePanel'),
    trigger = $('courses');
  const narrow = matchMedia('(max-width: 900px)');
  panel.innerHTML = stages
    .map(
      ({ name, lessons }, i) => `
  <button type="button" class="stageButton${lessons.length === 1 ? ' direct' : ''}" data-stage="${i}" id="stage-${i}" aria-controls="lessons-${i}">
    <span class="stageNumber" aria-hidden="true">0${i + 1}</span>${name}
  </button>
  <div role="group" class="lessonList" id="lessons-${i}" aria-labelledby="stage-${i}">
    ${lessons.map(({ key, title }) => `<button type="button" data-view="${key}">${title}</button>`).join('')}
  </div>`
    )
    .join('');
  const groups = [...panel.querySelectorAll('.stageButton')];
  const lessons = [...panel.querySelectorAll('[data-view]')];
  let active = 0,
    shown = 0;
  function browse(i) {
    shown = i;
    groups.forEach((b, j) => {
      const direct = narrow.matches && stages[j].lessons.length === 1;
      if (direct) {
        b.removeAttribute('aria-expanded');
        b.setAttribute('aria-pressed', j === active);
      } else {
        b.removeAttribute('aria-pressed');
        b.setAttribute('aria-expanded', i === j);
      }
      b.nextElementSibling.hidden = direct || i !== j;
    });
  }
  function close() {
    trigger.setAttribute('aria-expanded', 'false');
    browse(active);
  }
  function sync(key) {
    const entry = catalog.get(key);
    active = entry.stage;
    $('courseStage').textContent = stages[active].name;
    $('courseName').textContent = entry.short;
    trigger.setAttribute(
      'aria-label',
      '选择教学场景，当前为' + stages[active].name + '，' + entry.title
    );
    groups.forEach((b, i) => {
      b.disabled = !stages[i].lessons.some((l) => canVisit(l.key));
      b.classList.toggle('currentStage', i === active);
    });
    for (const b of lessons) {
      b.disabled = !canVisit(b.dataset.view);
      b.setAttribute('aria-pressed', b.dataset.view === key);
    }
    close();
  }
  function open() {
    trigger.setAttribute('aria-expanded', 'true');
    groups[active].scrollIntoView({ block: 'nearest' });
  }
  function choose(key) {
    selectScene(key);
    close();
    if (narrow.matches) trigger.focus({ preventScroll: true });
  }
  trigger.onclick = () => (trigger.getAttribute('aria-expanded') === 'true' ? close() : open());
  panel.onclick = (e) => {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    if (b.dataset.view) return choose(b.dataset.view);
    const i = Number(b.dataset.stage),
      items = stages[i].lessons;
    if (items.length === 1) return choose(items[0].key);
    browse(i);
    if (narrow.matches) {
      b.nextElementSibling.scrollIntoView({ block: 'nearest' });
      b.scrollIntoView({ block: 'nearest' });
    }
  };
  document.addEventListener('pointerdown', (e) => {
    if (
      !nav.contains(e.target) &&
      (shown !== active || trigger.getAttribute('aria-expanded') === 'true')
    )
      close();
  });
  nav.addEventListener('focusout', (e) => {
    if (!nav.contains(e.relatedTarget)) close();
  });
  narrow.addEventListener('change', close);
  nav.onkeydown = (e) => {
    const key = e.key;
    if (key === 'Escape') {
      e.preventDefault();
      close();
      (narrow.matches ? trigger : groups[active]).focus();
      return;
    }
    if (e.target === trigger) {
      if (key === 'ArrowDown') {
        e.preventDefault();
        open();
        groups[active].focus();
      }
      return;
    }
    const isStage = e.target.classList.contains('stageButton');
    if (!narrow.matches && key === 'ArrowDown' && isStage) {
      e.preventDefault();
      browse(+e.target.dataset.stage);
      e.target.nextElementSibling.querySelector('button:enabled').focus();
      return;
    }
    if (!narrow.matches && key === 'ArrowUp' && !isStage) {
      e.preventDefault();
      groups[shown].focus();
      return;
    }
    const buttons = narrow.matches
      ? [...panel.querySelectorAll('button:enabled')].filter((b) => b.offsetWidth)
      : (isStage ? groups : lessons).filter((b) => !b.disabled && b.offsetWidth);
    const idx = buttons.indexOf(e.target),
      n = buttons.length;
    const next = {
      Home: 0,
      End: n - 1,
      ArrowRight: (idx + 1) % n,
      ArrowLeft: (idx + n - 1) % n,
      ArrowDown: (idx + 1) % n,
      ArrowUp: (idx + n - 1) % n,
    }[key];
    if (Number.isInteger(next)) {
      e.preventDefault();
      buttons[next].focus();
    }
  };
  return { sync, close };
})();
