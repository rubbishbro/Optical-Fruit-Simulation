import { $, tell } from './ui.js';
export function attachDraft(model, pause) {
  const dialog = $('draftDialog'),
    input = $('draftRadius'),
    id = $('draftId');
  $('draft').onclick = () => {
    pause();
    const ring = model.ring();
    id.value = ring.id.slice(0, 85) + '-next';
    input.value = ring.radius === 8 ? 5 : 8;
    tell(
      'draftSource',
      ring.id +
        ' · 原光环 ' +
        ring.radius +
        ' mm · 保留种子 ' +
        ring.seed +
        ' 和每波长 ' +
        model.run().launched_photons +
        ' 个光子。'
    );
    const preview = () => {
      const radius = input.valueAsNumber;
      const ok =
        Number.isFinite(radius) &&
        radius >= 0.25 &&
        radius !== ring.radius &&
        /^[A-Za-z0-9][A-Za-z0-9_.-]{0,95}$/.test(id.value) &&
        id.value !== ring.id;
      $('draftPlot').hidden = !ok;
      tell(
        'draftCommand',
        ok
          ? [
              'python -m fruitsim_pipeline ring-trial',
              '--output-root runs',
              '--parent-id ' + ring.id,
              '--run-id ' + id.value,
              '--radius-mm ' + radius,
              '--expected-sha ' + ring.hashes.config,
            ].join(' ')
          : '请使用不同的有效编号和半径。'
      );
      if (!ok) return;
      const scale = 66 / Math.max(radius, ring.radius, 1);
      for (const [key, r] of [
        ['oldCircle', ring.radius],
        ['newCircle', radius],
        ['sensorCircle', 1],
      ])
        $(key).setAttribute('r', scale * r);
      tell('radiusLabel', radius + ' mm');
    };
    input.oninput = id.oninput = preview;
    preview();
    dialog.showModal();
  };
  $('closeDraft').onclick = () => dialog.close();
}
