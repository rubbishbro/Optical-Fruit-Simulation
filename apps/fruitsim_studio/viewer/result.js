import * as T from 'three';
import { position, segmentRegion, size } from './analysis.js';
const vec = (...v) => new T.Vector3(...v);
const source = '#ffbd51',
  sensor = '#64e5ff',
  skin = '#ffba70',
  flesh = '#4beac9';
const tau = Math.PI * 2;
export function experiment(mode, d) {
  const group = new T.Group(),
    pickables = [];
  let event = () => {},
    view;
  function add(o) {
    group.add(o);
    return o;
  }
  function basic(color, opacity = 1) {
    return new T.MeshBasicMaterial({
      color,
      side: T.DoubleSide,
      transparent: opacity < 1,
      opacity,
      depthWrite: opacity === 1,
    });
  }
  function circle(r, y, c, alpha = 1, thickness = 0) {
    const geo = thickness
      ? new T.RingGeometry(r - thickness / 2, r + thickness / 2, 144)
      : new T.CircleGeometry(r, 80);
    const o = add(new T.Mesh(geo, basic(c, alpha)));
    o.rotation.x = -Math.PI / 2;
    o.position.y = y;
    return o;
  }
  function line(pts, color, opacity = 1) {
    const g = new T.BufferGeometry().setFromPoints(pts.map((a) => vec(...a)));
    return add(
      new T.Line(
        g,
        new T.LineBasicMaterial({ color, transparent: opacity < 1, opacity, depthWrite: false })
      )
    );
  }
  function dot(pt, r, color) {
    const o = add(new T.Mesh(new T.SphereGeometry(r, 18, 12), basic(color)));
    o.position.set(...pt);
    return o;
  }
  function planeGrid(radius, spread) {
    const step = spread > 18 ? 2 : 1;
    const pos = (x, z) => [x, Math.sqrt(radius * radius - x * x - z * z), z];
    for (let j = -spread; j <= spread; j += step) {
      const pts = [];
      for (let k = -spread; k <= spread; k += 0.25) pts.push(pos(k, j));
      line(pts, radius === 40 ? '#8dd0d3' : '#f2b975', radius === 40 ? 0.19 : 0.14);
      line(
        pts.map(([x, y, z]) => [z, y, x]),
        radius === 40 ? '#8dd0d3' : '#f2b975',
        radius === 40 ? 0.19 : 0.14
      );
    }
  }
  function path(ray, color, opacity) {
    const pts = ray.pts.map(position);
    return line(pts, color, opacity);
  }
  if (mode === 'section') {
    const shell = new T.MeshStandardMaterial({ color: 0xb63420, roughness: 0.5, side: T.DoubleSide });
    add(new T.Mesh(new T.SphereGeometry(40, 96, 56, Math.PI, Math.PI), shell));
    add(
      new T.Mesh(
        new T.CircleGeometry(39, 160),
        new T.MeshStandardMaterial({ color: 0xffdc97, roughness: 0.94, side: T.DoubleSide })
      )
    );
    add(new T.Mesh(new T.RingGeometry(39, 40, 160), basic('#e87844')));
    // z=0 cuts the model in half. Guide segments end at the first intersection with the outer surface.
    circle(d.radius, 45, source, 1, 0.5);
    circle(1, 40.2, sensor);
    circle(1.06, 40.2, sensor, 1, 0.08);
    for (let j = 0; j < 24; j++) {
      const v = vec(d.radius * Math.cos((j * tau) / 24), 45, d.radius * Math.sin((j * tau) / 24));
      line([v.toArray(), v.clone().setLength(40).toArray()], source, 0.77);
    }
    line(
      [
        [-1, 40.18, 0.01],
        [1, 40.18, 0.01],
      ],
      sensor
    );
    const cross = () =>
      d.close
        ? [vec(0, 41.4, 0), vec(0.12, 0.24, 1), d.radius + 2.5]
        : [vec(0, 2, 0), vec(0.29, 0.16, 1), 49];
    view = cross;
  } else if (mode === 'photon') {
    const pts = d.ray.pts.map(position),
      bounds = new T.Box3().setFromPoints(pts.map((a) => vec(...a)));
    bounds.expandByPoint(vec(0, 40.2, 0));
    const center = bounds.getCenter(vec()),
      scale = Math.max(3.4, bounds.getSize(vec()).length() * 0.64);
    const spread = Math.min(
      24,
      Math.ceil(Math.max(...pts.map((v) => Math.max(Math.abs(v[0]), Math.abs(v[2])))) + 2)
    );
    planeGrid(40, spread);
    planeGrid(39, spread);
    circle(1, 40.2, sensor, 0.32);
    circle(1, 40.2, sensor, 1, 0.055);
    const entry = pts[0],
      u = vec(...entry);
    u.y = 0;
    u.normalize();
    view = () => [center, vec(-u.z + 0.17 * u.x, 0.52, u.x + 0.17 * u.z), scale];
    if (d.others) for (const other of d.rays) if (other !== d.ray) path(other, '#9dd9ff', 0.17);
    path(d.ray, '#d4edf7', 0.28);
    // Draw colored segments, with a marker on every recorded event.
    const a = [],
      cols = [];
    for (let i = 1; i < pts.length; i++) {
      a.push(...pts[i - 1], ...pts[i]);
      const region = segmentRegion(d.ray, i - 1);
      const col = new T.Color(region === 1 ? skin : region === 0 ? flesh : '#a9bac2').toArray();
      cols.push(...col, ...col);
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(a, 3));
    geo.setAttribute('color', new T.Float32BufferAttribute(cols, 3));
    add(new T.LineSegments(geo, new T.LineBasicMaterial({ vertexColors: true })));
    add(
      new T.Points(geo, new T.PointsMaterial({ size: 3.4, vertexColors: true, sizeAttenuation: false }))
    );
    dot(entry, 0.021 * scale, source);
    const head = dot(entry, scale * 0.026, '#fff6be');
    const halo = dot(entry, scale * 0.055, '#febe44');
    halo.material.transparent = true;
    halo.material.opacity = 0.32;
    event = (i) => {
      geo.setDrawRange(0, i * 2);
      head.position.set(...pts[i]);
      halo.position.copy(head.position);
    };
    event(d.index);
  } else {
    const data = d.map.list.filter(
      (v) =>
        v.value >= (d.map.peak * d.threshold) / 100 &&
        (!d.slice || Math.abs(v.center[1] - (40 - d.depth)) < 0.25)
    );
    if (data.length) {
      const cubes = new T.InstancedMesh(
        new T.BoxGeometry(size * 0.86, size * 0.86, size * 0.86),
        new T.MeshBasicMaterial({ transparent: true, opacity: 0.84 }),
        data.length
      );
      data.forEach((v, i) => {
        cubes.setMatrixAt(i, new T.Matrix4().makeTranslation(...v.center));
        cubes.setColorAt(i, new T.Color(v.color));
      });
      add(cubes);
      pickables.push(cubes);
    }
    const delta = Math.max(
      7,
      Math.max(
        ...d.map.list
          .filter((v) => v.value >= d.map.peak * 0.02)
          .map((v) => Math.hypot(v.center[0], v.center[2], 40 - v.center[1]))
      ) * 0.87
    );
    if (!d.slice) {
      circle(1, 40.2, sensor, 0.38);
      circle(1, 40.2, sensor, 1, 0.07);
    }
    if (d.slice) {
      const grid = new T.GridHelper(24, 24, 0x8be0de, 0x588688);
      grid.position.y = 40 - d.depth - 0.265;
      grid.material.transparent = true;
      grid.material.opacity = 0.32;
      add(grid);
      view = () => [vec(0, 40 - d.depth, 0), vec(0, 1, 0.0001), delta];
    } else {
      planeGrid(40, 12);
      view = () => [vec(0, 36, 0), vec(0.63, 0.58, 1), delta];
    }
    const mark = add(
      new T.Mesh(
        new T.BoxGeometry(0.525, 0.525, 0.525),
        new T.MeshBasicMaterial({
          color: 0xffffff,
          wireframe: true,
          depthTest: false,
          transparent: true,
        })
      )
    );
    mark.visible = false;
    mark.renderOrder = 9;
    return {
      group,
      dispose,
      camera: view,
      move: event,
      pick(r, fn) {
        const hit = r.intersectObjects(pickables, false)[0];
        if (hit) {
          const v = data[hit.instanceId];
          mark.position.set(...v.center);
          mark.visible = true;
          fn(v);
        }
      },
    };
  }
  function dispose() {
    const all = new Set();
    group.traverse((o) => {
      if (o.isInstancedMesh) o.dispose();
      if (o.geometry) all.add(o.geometry);
      if (o.material) all.add(o.material);
    });
    for (const resource of all) resource.dispose();
  }
  return { group, dispose, camera: view, move: event, pick() {} };
}
