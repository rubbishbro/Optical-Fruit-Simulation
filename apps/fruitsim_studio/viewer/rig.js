import * as T from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import glb from '../rig.glb';
import audit from '../rig.json';

// Generate a deterministic peel texture in cylindrical coordinates, independent of optical coefficients.
function peel(geometry) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const pen = canvas.getContext('2d'),
    im = pen.createImageData(1024, 512);
  let seed = 8811;
  const rnd = () => (seed = (1664525 * seed + 1013904223) >>> 0) / 4294967296;
  const phases = Array.from({ length: 60 }, () => rnd() * Math.PI * 2);
  for (let x = 0; x < 1024; x++) {
    for (let y = 0; y < 512; y++) {
      const u = (x / 1024) * Math.PI * 2,
        v = y / 512;
      const a = u + 0.03 * Math.cos(v * 4 + u * 5);
      let streak = 0;
      for (let j = 0; j < 12; j++)
        streak += Math.sin((6 + j * 7) * a + phases[j] + Math.cos(u * 3 + v * 7)) / (1 + j * 0.18);
      const variegation = (1 + Math.sin(a * 4 + v * 4)) * 0.5;
      const blush = Math.min(
        1,
        Math.max(0, Math.pow(Math.abs(v - 0.4) * 1.7, 3) + 0.23 * variegation + 0.095 * streak)
      );
      const p = (y * 1024 + x) * 4,
        noise = 9 * (rnd() - 0.5);
      im.data[p] = 181 + 50 * blush + streak * 4 + noise;
      im.data[p + 1] = 16 + 106 * blush ** 1.7 + noise;
      im.data[p + 2] = 20 + 19 * blush + noise;
      im.data[p + 3] = 255;
    }
  }
  pen.putImageData(im, 0, 0);
  for (let i = 0; i < 4800; i++) {
    pen.fillStyle = 'rgba(255,217,138,' + (0.07 + 0.63 * rnd()) + ')';
    pen.beginPath();
    pen.arc(rnd() * 1024, rnd() * 512, 0.28 + 0.88 * rnd(), 0, Math.PI * 2);
    pen.fill();
  }
  const tex = new T.CanvasTexture(canvas);
  tex.wrapS = T.RepeatWrapping;
  tex.colorSpace = T.SRGBColorSpace;
  tex.anisotropy = 4;
  const g = geometry.index ? geometry.toNonIndexed() : geometry.clone(),
    p = g.attributes.position,
    uv = [];
  for (let i = 0; i < p.count; i += 3) {
    const u = [0, 1, 2].map((j) => 0.5 + Math.atan2(p.getZ(i + j), p.getX(i + j)) / (2 * Math.PI));
    const wrap = Math.max(...u) - Math.min(...u) > 0.5;
    u.forEach((s, j) => uv.push(s + (wrap && s < 0.5 ? 1 : 0), 0.5 + p.getY(i + j) / 0.071));
  }
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  return [g, new T.MeshStandardMaterial({ map: tex, roughness: 0.43, bumpMap: tex, bumpScale: 0.025 })];
}
export async function rig() {
  const buffer = glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength);
  const root = (await new GLTFLoader().parseAsync(buffer, '')).scene;
  root.scale.setScalar(1000);
  root.updateMatrixWorld(true);
  const meshes = [],
    parts = { apple: [], sensor: [], light: [] };
  let maxError = 0;
  root.traverse((o) => {
    if (!o.isMesh) return;
    const entry = audit.nodes[o.name];
    if (!entry) throw Error('未识别装置部件 ' + o.name);
    const bounds = new T.Box3().setFromObject(o, true);
    for (const k of ['min', 'max'])
      entry[k].forEach(
        (v, i) => (maxError = Math.max(maxError, Math.abs(bounds[k].getComponent(i) - v)))
      );
    let kind = 'light';
    if (o.name === 'BlenderApple') {
      kind = 'apple';
      [o.geometry, o.material] = peel(o.geometry);
    } else if (o.name.startsWith('Detector')) {
      kind = 'sensor';
      o.material = new T.MeshStandardMaterial(
        o.name.endsWith('Glass')
          ? { color: 0x138f96, emissive: 0x0a534f, metalness: 0.25, roughness: 0.16 }
          : { color: 0x638396, metalness: 0.56, roughness: 0.38 }
      );
    } else
      o.material = new T.MeshStandardMaterial(
        o.name.includes('Emitter')
          ? { color: 0xffdc84, emissive: 0xffac32, emissiveIntensity: 1.2 }
          : { color: 0x7897ac, roughness: 0.27, metalness: 0.51 }
      );
    o.userData.kind = kind;
    parts[kind].push(o);
    meshes.push(o);
  });
  if (meshes.length !== 27 || maxError > 0.0001) throw Error('GLB 坐标校验失败');
  // The authored source is a teaching rig. This extra carrier and the guide lines are presentation aids.
  const stand = new T.Group(),
    axes = new T.Group(),
    carrier = new T.Group();
  stand.add(root, axes, carrier);
  const rail = (radius, y, r, color) => {
    const m = new T.Mesh(
      new T.TorusGeometry(radius, r, 8, 144),
      new T.MeshStandardMaterial({ color, roughness: 0.38, metalness: 0.4 })
    );
    m.rotation.x = Math.PI / 2;
    m.position.y = y;
    carrier.add(m);
  };
  rail(40, -20.6, 1.07, 0x496677);
  rail(40, -21.25, 0.26, 0x80b2c6);
  const lineMat = new T.LineDashedMaterial({
    color: 0xffcc74,
    dashSize: 1,
    gapSize: 0.55,
    transparent: true,
    opacity: 0.86,
  });
  function arrange(offset) {
    for (const o of parts.light) o.position.y = -offset * 0.001;
    carrier.position.y = -offset;
    for (const o of parts.sensor) o.position.y = -offset * 0.00125;
    axes.children.forEach((o) => o.geometry.dispose());
    axes.clear();
    stand.updateMatrixWorld(true);
    for (const o of parts.light.filter((m) => m.name.includes('Emitter'))) {
      const a = new T.Box3().setFromObject(o).getCenter(new T.Vector3());
      const b = a.clone().normalize().multiplyScalar(28);
      const line = new T.Line(new T.BufferGeometry().setFromPoints([a, b]), lineMat);
      line.computeLineDistances();
      axes.add(line);
    }
  }
  arrange(0);
  return { stand, meshes, axes, arrange, maxError, parts };
}
