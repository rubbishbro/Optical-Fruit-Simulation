// A physical Run can change independently of the ML lesson and its locked choice.
window.projection = {
  open(key, signal, rings, lesson) {
    const selection = Probe.resolve(rings, key);
    if (!selection) return false;
    const { ring, bin, ray, index } = selection;
    const changed = D.rings !== rings;
    D.rings = rings;
    Object.assign(prefs, { ring, bin, ray });
    projectedEvent = index;
    const count = (rings[ring].spectra[bin].rays[ray]?.pts.length ?? 1) - 1;
    const time = count ? segment * (1 + index / count) : 0;
    if (state.scene === 'signal') {
      state.time = time;
      if (changed) openCourse();
      $('sample').value = ring;
      refresh();
    } else {
      if (signal || 'signal' in progress) progress.signal = time;
      if (signal) selectScene('signal');
    }
    // Only expose the active lesson. A URL must not bypass the blind comparison.
    if (catalog.has(lesson)) selectScene(lesson);
    this.onScene?.(state.scene);
    return true;
  },
  read() {
    courseNav.close();
    pause();
    return Probe.snapshot(D.rings, prefs, projectedEvent);
  },
};
