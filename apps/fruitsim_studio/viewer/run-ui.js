import { attachDraft } from './draft.js';
import { openRun, latest } from './runs.mjs';
import { $, tell } from './ui.js';
export function attachRuns(model, replace, pause) {
  if (!RUN_API_ENABLED) {
    tell('status', '在线演示');
    return;
  }
  if (!/^https?:$/.test(location.protocol)) return;
  attachDraft(model, pause);
  const offline = model.db.rings,
    issue = latest();
  const dialog = $('runs'),
    open = $('openRun'),
    load = $('loadTraces');
  open.hidden = false;
  open.onclick = () => {
    pause();
    if (load.disabled) {
      issue.cancel();
      load.disabled = false;
      tell('traceNote', '');
    }
    dialog.showModal();
    $('runId').focus();
  };
  function dismiss() {
    issue.cancel();
    tell('runMessage', '');
    dialog.close();
  }
  $('closeRuns').onclick = dismiss;
  dialog.oncancel = (e) => {
    e.preventDefault();
    dismiss();
  };
  const error = (e) =>
    tell('runMessage', '读取失败 · ' + e.message + '。当前实验已保留，可关闭窗口或重试。');
  function show(rings, label, nm) {
    $('draft').hidden = rings === offline || !rings[0].compatible || rings[0].backend !== 'cpu';
    replace(rings, nm);
    tell('status', label);
    tell('runMessage', '');
    dialog.close();
  }
  $('offline').onclick = () =>
    issue(
      () => offline,
      (rings) => {
        load.hidden = true;
        load.onclick = null;
        tell('traceNote', '');
        show(rings, '离线实验');
      },
      error
    );
  $('requestRun').onsubmit = (e) => {
    e.preventDefault();
    const id = $('runId').value.trim();
    tell('runMessage', '正在校验 ' + id + ' 的配置、样本和光谱…');
    issue(
      (signal) => openRun(id, signal),
      ({ ring, load: fetchRays }) => {
        load.hidden = !fetchRays;
        load.disabled = false;
        tell('traceNote', '');
        load.onclick = () => {
          if (!fetchRays) return;
          load.disabled = true;
          tell('traceNote', '正在核对轨迹…');
          issue(
            fetchRays,
            (result) => {
              const nm = model.wave();
              load.hidden = true;
              tell('traceNote', '');
              replace([result], nm, true);
            },
            (err) => {
              load.disabled = false;
              tell('traceNote', '轨迹不可用 · ' + err.message);
            }
          );
        };
        show([ring], id);
      },
      error
    );
  };
}
