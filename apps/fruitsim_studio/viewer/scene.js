import * as T from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { rig } from './rig.js';
import { experiment } from './result.js';
export async function create(host) {
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(32, 1, 0.03, 2000);
  const renderer = new T.WebGLRenderer({
    alpha: true,
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
  renderer.setClearColor(0x112d38, 0);
  const canvas = renderer.domElement;
  host.append(canvas);
  canvas.tabIndex = 0;
  canvas.setAttribute('aria-label', '三维视图，拖动旋转，滚轮缩放，方向键旋转');
  canvas.style.display = 'block';
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = false;
  controls.minDistance = 1;
  controls.maxDistance = 520;
  controls.zoomSpeed = 1.1;
  const fill = new T.HemisphereLight(0xe8faff, 0xa1c7d5, 1.58);
  scene.add(fill);
  for (const [x, y, z, color, power] of [
    [-5, 7, 4, 0xfff2dd, 2.35],
    [1, 3, -4, 0xc5edf9, 3.6],
    [2, -4, 1, 0xffe1b5, 0.84],
  ]) {
    const lamp = new T.DirectionalLight(color, power);
    lamp.position.set(x, y, z);
    scene.add(lamp);
  }
  const model = await rig();
  scene.add(model.stand);
  const raycaster = new T.Raycaster(),
    mouse = new T.Vector2();
  let obj = null,
    mode = 'rig',
    params = {},
    changed = () => {},
    click = () => {},
    start = null;
  const render = () => {
    renderer.render(scene, camera);
    changed();
  };
  const offset = new T.Vector3();
  function fit(center, vector, radius) {
    controls.target.copy(center);
    const f = Math.min(1, camera.aspect / 1.17);
    const d = radius / Math.sin(T.MathUtils.degToRad(camera.fov * 0.5)) / f;
    controls.minDistance = d * 0.08;
    controls.maxDistance = d * 4;
    camera.position.copy(center).addScaledVector(vector.normalize(), d);
    controls.update();
    render();
  }
  function reset() {
    if (mode === 'rig')
      fit(
        new T.Vector3(0, -7 - (params.offset || 0) * 0.58, 0),
        new T.Vector3(0.49, 0.24, 1),
        55 + (params.offset || 0) * 0.8
      );
    else fit(...obj.camera());
  }
  function resize() {
    const w = host.clientWidth,
      h = host.clientHeight;
    if (w < 2 || h < 2) return;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    render();
  }
  function zoom(n) {
    if (!n) return reset();
    offset.subVectors(camera.position, controls.target);
    camera.position.copy(controls.target).addScaledVector(offset, n > 0 ? 0.82 : 1.22);
    controls.update();
  }
  function configure(key, data, home = true) {
    const prev = mode;
    mode = key;
    params = data;
    model.stand.visible = key === 'rig';
    if (obj) {
      scene.remove(obj.group);
      obj.dispose();
      obj = null;
    }
    if (key === 'rig') {
      model.arrange(data.offset);
      model.axes.visible = data.guides;
    } else {
      obj = experiment(key, data);
      scene.add(obj.group);
    }
    if (home || prev !== key) reset();
    else render();
  }
  function project(a) {
    const v = new T.Vector3(...a).project(camera);
    return [((v.x + 1) * host.clientWidth) / 2, ((1 - v.y) * host.clientHeight) / 2, v.z];
  }
  canvas.addEventListener('pointerdown', (e) => {
    start = [e.clientX, e.clientY];
  });
  canvas.addEventListener('pointerup', (e) => {
    if (!start || Math.hypot(e.clientX - start[0], e.clientY - start[1]) > 5) return;
    const box = canvas.getBoundingClientRect();
    mouse.set(
      (2 * (e.clientX - box.left)) / box.width - 1,
      1 - (2 * (e.clientY - box.top)) / box.height
    );
    raycaster.setFromCamera(mouse, camera);
    if (mode === 'rig') {
      const h = raycaster.intersectObjects(model.meshes, false)[0];
      if (h) click(h.object.userData.kind);
    } else obj.pick(raycaster, click);
  });
  canvas.addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', '+', '-', 'Home'].includes(e.key)) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Home') return reset();
    if (e.key === '+' || e.key === '-') return zoom(e.key === '+' ? 1 : -1);
    const sph = new T.Spherical().setFromVector3(offset.subVectors(camera.position, controls.target));
    sph.theta += e.key === 'ArrowLeft' ? -0.12 : e.key === 'ArrowRight' ? 0.12 : 0;
    sph.phi += e.key === 'ArrowDown' ? 0.12 : e.key === 'ArrowUp' ? -0.12 : 0;
    sph.makeSafe();
    camera.position.copy(controls.target).add(offset.setFromSpherical(sph));
    controls.update();
  });
  controls.addEventListener('change', render);
  resize();
  reset();
  new ResizeObserver(resize).observe(host);
  return {
    configure,
    zoom,
    reset,
    project,
    resize,
    render,
    move(i) {
      obj?.move(i);
      render();
    },
    onDraw(fn) {
      changed = fn;
    },
    onPick(fn) {
      click = fn;
    },
    boundsError: model.maxError,
    focus(key) {
      const box = new T.Box3();
      for (const o of model.parts[key]) box.expandByObject(o);
      fit(
        box.getCenter(new T.Vector3()),
        new T.Vector3(0.54, key === 'sensor' ? 0.24 : 0.34, 1),
        key === 'light' ? 51 : key === 'sensor' ? 33 : 40
      );
    },
    get camera() {
      return camera.position.toArray();
    },
  };
}
