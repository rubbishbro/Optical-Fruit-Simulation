// C++ Cartesian frame -> right-handed Y-up, looking at the illuminated pole from above.
export function position(a) {
  return [a[0] / 10000, -a[2] / 10000, a[1] / 10000];
}
export const distance = (a) => Math.hypot(...a);
export const size = 0.5;
export const palette = ['#34569f', '#328fce', '#1dd1c7', '#a0ec96', '#ffe077', '#ff863f', '#fa483c'];

// Split at every voxel face so long steps contribute to all the traversed cells.
export function mapPaths(rays) {
  const cells = new Map(),
    bins = Array(8).fill(0);
  let sum = 0,
    weight = 0;
  for (const ray of rays) {
    weight += ray.w;
    bins[Math.min(7, Math.floor(ray.depth))] += ray.w;
    let a = position(ray.pts[0]);
    for (let i = 1; i < ray.pts.length; i++) {
      const b = position(ray.pts[i]),
        delta = b.map((x, j) => x - a[j]),
        len = distance(delta);
      const cuts = [0, 1];
      for (let j = 0; j < 3; j++) {
        const min = Math.min(a[j], b[j]),
          max = Math.max(a[j], b[j]);
        for (let u = (Math.floor(min / size) + 1) * size; u < max; u += size)
          cuts.push((u - a[j]) / delta[j]);
      }
      cuts.sort((x, y) => x - y);
      for (let m = 1; m < cuts.length; m++) {
        const mid = (cuts[m] + cuts[m - 1]) / 2,
          ds = (cuts[m] - cuts[m - 1]) * len * ray.w;
        if (ds <= 1e-12) continue;
        const center = a.map((x, j) => (Math.floor((x + mid * delta[j]) / size) + 0.5) * size);
        const key = center.join(',');
        let v = cells.get(key);
        if (!v) {
          v = { center, value: 0 };
          cells.set(key, v);
        }
        v.value += ds;
        sum += ds;
      }
      a = b;
    }
  }
  const list = [...cells.values()].sort((a, b) => b.value - a.value);
  const peak = list[0]?.value ?? 0;
  for (const cell of list)
    cell.color = palette[Math.round((Math.log1p((99 * cell.value) / peak) / Math.log(100)) * 6)];
  return { list, peak, sum, weight, bins: bins.map((v) => (weight ? v / weight : 0)) };
}

// The kernel records the region after each event. The following segment starts there.
export const eventRegion = (p) => p[4] ?? null;
export const segmentRegion = (ray, start) => eventRegion(ray.pts[start]);
export const eventLabel = (p) =>
  ({ '-1': '外部', 0: '果肉', 1: '果皮' })[eventRegion(p)] ?? '区域未记录';
