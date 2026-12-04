// PODM Girl v1 / v2 viewer: GLBs exported from Blender (cc5_female_idle_2) + the Blender lighting rebuilt in three.js.
// Light / camera data come from assets/scene_<name>.json (Blender world matrices, Z-up) and are converted to Y-up here.
// ?v=1 | 2 | 12 (side by side, default)   test hooks: ?shot&t=4.2&az=30&zoom=2&focus=CC_Base_Head
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';

const Q = new URLSearchParams(location.search);
const SHOT = Q.has('shot');                     // test hook: hide UI, render a fixed time (?shot&t=4.2)
const info = (window.__info = { errors: [], ready: false });
window.addEventListener('error', (e) => info.errors.push(String(e.message)));
if (SHOT) document.body.classList.add('shot');

// the two versions: each has its own Blender look (v1 AgX Medium High Contrast, v2 AgX Base Contrast) and world light
const VERS = {
  1: { glb: 'assets/podm_v1.glb?v=19a0f1cfa9', scene: 'assets/scene_podm_v1.json?v=44556736c5', look: { c: 1.15, s: 1.05 }, label: 'v1' },
  2: { glb: 'assets/podm_v2.glb?v=e56f2b83e6', scene: 'assets/scene_podm_v2.json?v=8b11b46711', look: { c: 1.0, s: 1.0 }, label: 'v2' },
};
let mode = ['1', '2', '12'].includes(Q.get('v')) ? Q.get('v') : '12';

// ---------- renderer ----------
// Blender renders with AgX + a "look"; three.js only has plain AgX, so a small look goes on top (contrast around
// mid-grey and saturation, in display space). The look values are uniforms, so each model keeps its own.
const EXPOSURE = Number(Q.get('exposure') || 0.64);
THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(
  /vec3 CustomToneMapping\( vec3 color \) \{[^}]*\}/,
  `uniform float uLookC; uniform float uLookS;
  vec3 CustomToneMapping( vec3 color ) {
    vec3 c = AgXToneMapping( color );
    vec3 p = pow( max( c, vec3( 0.0 ) ), vec3( 1.0 / 2.2 ) );
    float l = dot( p, vec3( 0.2126, 0.7152, 0.0722 ) );
    p = mix( vec3( l ), p, uLookS );
    p = ( p - 0.42 ) * uLookC + 0.42;
    return pow( clamp( p, 0.0, 1.0 ), vec3( 2.2 ) );
  }`);
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: SHOT });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.CustomToneMapping;       // AgX + look (see above)
renderer.toneMappingExposure = EXPOSURE;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
RectAreaLightUniformsLib.init();

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x000000);

// Blender (Z-up) -> three.js (Y-up): (x, y, z) -> (x, z, -y), same mapping as the glTF exporter
const B2T = new THREE.Matrix4().set(1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1);
const fromBlender = (rows) => B2T.clone().multiply(new THREE.Matrix4().set(...rows.flat()));
const bvec = (v) => new THREE.Vector3(v[0], v[2], -v[1]);
const lin = (c) => new THREE.Color().setRGB(c[0], c[1], c[2], THREE.LinearSRGBColorSpace);

// ---------- per-material patch: look + world light strength (+ warm skin wrap, + v2 closed-eye texture) ----------
function patchMaterial(m, U, extra) {
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U);
    s.fragmentShader = 'uniform float uAmb;\n' + s.fragmentShader.replace('#include <lights_fragment_end>',
      '#include <lights_fragment_end>\n reflectedLight.indirectDiffuse *= uAmb;' +
      // soft warm wrap so skin is not as hard as plain PBR (no SSS in WebGL)
      (/Skin/i.test(m.name) ? '\n reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(0.10, 0.035, 0.02);' : ''));
    if (extra) extra(s);
  };
  m.customProgramCacheKey = () => `podm-${m.name}-${extra ? 'x' : ''}`;
  m.needsUpdate = true;
}
// v2 head: the closed-eye picture is mixed in by the blink weight of each side (Blender: V2_EyesMix, ramp 0.45 - 0.8)
function closedEyePatch(closedTex, blink) {
  return (s) => {
    Object.assign(s.uniforms, { closedMap: { value: closedTex }, blinkL: blink.L, blinkR: blink.R });
    s.vertexShader = 'varying float vSideX;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vSideX = position.x;');
    s.fragmentShader = 'uniform sampler2D closedMap; uniform float blinkL; uniform float blinkR; varying float vSideX;\n' +
      s.fragmentShader.replace('#include <map_fragment>', `#ifdef USE_MAP
        vec4 sampledDiffuseColor = texture2D( map, vMapUv );
        float bl = vSideX > 0.0 ? blinkL : blinkR;
        sampledDiffuseColor = mix( sampledDiffuseColor, texture2D( closedMap, vMapUv ), clamp( ( bl - 0.45 ) / 0.35, 0.0, 1.0 ) );
        diffuseColor *= sampledDiffuseColor;
      #endif`);
  };
}

// ---------- loading ----------
const prog = document.getElementById('prog');
const metas = {};
await Promise.all(Object.entries(VERS).map(async ([k, V]) => { metas[k] = await (await fetch(V.scene)).json(); }));
const meta = metas[1];

// ---------- camera: the Blender "Studio - Portrait" ortho camera ----------
const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 60);
fromBlender(meta.camera.matrix).decompose(camera.position, camera.quaternion, new THREE.Vector3());
const [rx, ry] = meta.camera.res;
const HALF_LONG = meta.camera.ortho_scale / 2;                    // ortho_scale spans the longer render side
const HALF_H = ry >= rx ? HALF_LONG : HALF_LONG * (ry / rx);
const HALF_W = ry >= rx ? HALF_LONG * (rx / ry) : HALF_LONG;
const PAD_TOP = SHOT ? 0 : 0.05, PAD_BOTTOM = SHOT ? 0 : 0.17;
const SPREAD = 0.36;                                               // side by side: each model this far from the centre (m)
function fit() {
  const w = window.innerWidth, h = window.innerHeight, a = w / h;
  const halfW = mode === '12' ? HALF_W + SPREAD : HALF_W;
  let hh = HALF_H;
  if (hh * a < halfW) hh = halfW / a;                                // narrow screens: keep the full width visible
  const top = hh * (1 + PAD_TOP), bottom = -hh * (1 + PAD_BOTTOM), half = (top - bottom) / 2;
  Object.assign(camera, { top, bottom, left: -half * a, right: half * a });
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
}
fit();
window.addEventListener('resize', fit);

const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
const T = bvec(meta.target);
const orbitTarget = camera.position.clone().addScaledVector(fwd, fwd.dot(T.clone().sub(camera.position)));
const controls = new OrbitControls(camera, canvas);
controls.target.copy(orbitTarget);
controls.enableDamping = true;
controls.minZoom = 0.4; controls.maxZoom = 6;
controls.autoRotateSpeed = 1.2;
controls.update();
controls.saveState();
// side by side: the models stand apart along the camera's right direction (on the floor plane)
const RIGHT = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion).setY(0).normalize();

// ---------- lights: Blender area lights -> RectAreaLight (same size, power -> radiance) ----------
const NAMES = {
  Ref_Key: 'ไฟหลัก', Ref_Fill: 'ไฟเสริม', Ref_Rim_Warm: 'ริมไลท์ส้ม (หลัง)', Ref_Rim_Back: 'ริมไลท์หลังซ้าย',
  Ref_Top: 'ไฟบน', Ref_Bounce: 'ไฟสะท้อนพื้น',
};
const KEY_SHADOW_SHARE = 0.45;   // part of the key light given to a shadow-casting directional light
const lightRows = [];
let keyDir = null;
for (const L of meta.lights) {
  const w = L.size, h = L.size_y;
  const radiance = L.energy / (Math.PI * w * h);                     // Cycles: L = P / (pi * A)
  const rect = new THREE.RectAreaLight(lin(L.color), radiance, w, h);
  fromBlender(L.matrix).decompose(rect.position, rect.quaternion, new THREE.Vector3());
  scene.add(rect);
  const row = { name: L.name, label: NAMES[L.name] || L.name, color: lin(L.color), base: radiance, lights: [[rect, 1]] };
  if (L.name === 'Ref_Key') {
    const d = rect.position.distanceTo(T);
    const dir = new THREE.DirectionalLight(lin(L.color), 0);
    dir.position.copy(rect.position); dir.target.position.copy(T);
    dir.castShadow = true;
    Object.assign(dir.shadow.camera, { left: -1.5, right: 1.5, top: 1.5, bottom: -1.5, near: 0.5, far: 8 });
    dir.shadow.mapSize.set(2048, 2048);
    dir.shadow.bias = -0.0004; dir.shadow.normalBias = 0.02; dir.shadow.radius = 6; dir.shadow.blurSamples = 16;
    scene.add(dir, dir.target);
    row.lights = [[rect, 1 - KEY_SHADOW_SHARE], [dir, KEY_SHADOW_SHARE * (w * h) / (d * d)]];
    keyDir = dir;
  }
  lightRows.push(row);
}
// world light: same colour in both files, the strength differs (v1 0.15, v2 0.4) -> per-material uAmb
const amb = new THREE.AmbientLight(lin(meta.ambient.color), 0);
scene.add(amb);
lightRows.push({ name: 'ambient', label: 'แสงรอบทิศ', color: lin(meta.ambient.color), base: Math.PI, lights: [[amb, 1]] });
function applyLight(row) {
  for (const [l, share] of row.lights) l.intensity = row.on ? row.base * share * row.mul : 0;
}
const lightsEl = document.getElementById('lights');
for (const row of lightRows) {
  row.on = Q.get('off')?.split(',').includes(row.name) ? false : true;
  row.mul = Number(Q.get(`m_${row.name}`) || 1);
  const el = document.createElement('div'); el.className = 'row';
  const hex = '#' + row.color.clone().convertLinearToSRGB().getHexString();
  el.innerHTML = `<input type="checkbox" ${row.on ? 'checked' : ''}><label><span class="sw" style="background:${hex}"></span>${row.label}</label>` +
                 `<input type="range" min="0" max="2.5" step="0.01" value="${row.mul}" title="ความแรง">`;
  const [cb, , rg] = el.children;
  cb.addEventListener('change', () => { row.on = cb.checked; applyLight(row); });
  rg.addEventListener('input', () => { row.mul = Number(rg.value); applyLight(row); });
  lightsEl.appendChild(el);
  applyLight(row);
}

// optional stage floor (off by default: the render has a pure black background)
const stageU = { uLookC: { value: 1.0 }, uLookS: { value: 1.0 }, uAmb: { value: 0.3 } };
const stage = new THREE.Mesh(
  new THREE.CircleGeometry(2.0, 96),
  new THREE.MeshStandardMaterial({ color: 0x2a2420, roughness: 0.9, transparent: true, alphaMap: radialAlpha() }),
);
stage.material.name = 'Stage';
patchMaterial(stage.material, stageU);
stage.rotation.x = -Math.PI / 2; stage.receiveShadow = true; stage.visible = false;
stage.position.set(T.x, 0.001, T.z);
scene.add(stage);
function radialAlpha() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d'), gr = g.createRadialGradient(128, 128, 10, 128, 128, 128);
  gr.addColorStop(0, '#fff'); gr.addColorStop(0.55, '#888'); gr.addColorStop(1, '#000');
  g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(c);
}

// ---------- models + animation ----------
const loaded = {};
const total = { 1: 0, 2: 0 }, done = { 1: 0, 2: 0 };
function progress() {
  const t = total[1] + total[2];
  if (t) prog.style.width = `${Math.round(((done[1] + done[2]) / t) * 100)}%`;
}
const aniso = renderer.capabilities.getMaxAnisotropy();
// Draco-compressed GLBs (smaller download); the decoder ships with three in node_modules
const gltfLoader = new GLTFLoader().setDRACOLoader(new DRACOLoader().setDecoderPath('./vendor/draco/'));
async function loadVersion(k) {
  const V = VERS[k], M = metas[k];
  const gltf = await gltfLoader.loadAsync(V.glb, (e) => { total[k] = e.total || total[k]; done[k] = e.loaded; progress(); });
  const model = gltf.scene;
  const U = { uLookC: { value: V.look.c }, uLookS: { value: V.look.s }, uAmb: { value: M.ambient ? M.ambient.strength : 0 } };
  const blink = { L: { value: 0 }, R: { value: 0 } };
  let closedTex = null, blinkMesh = null;
  if (M.head_closed) {
    closedTex = await new THREE.TextureLoader().loadAsync(`assets/${M.head_closed}`);
    closedTex.colorSpace = THREE.SRGBColorSpace; closedTex.flipY = false; closedTex.anisotropy = aniso;
  }
  model.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false;
    const m = o.material;
    if (m.map) m.map.anisotropy = aniso;
    const isHead = closedTex && m.name === 'PODM_Skin_Head';
    patchMaterial(m, U, isHead ? closedEyePatch(closedTex, blink) : null);
    if (isHead) blinkMesh = o;
  });
  const mixer = new THREE.AnimationMixer(model);
  let duration = 0;
  for (const clip of gltf.animations) { mixer.clipAction(clip).play(); duration = Math.max(duration, clip.duration); }
  const iL = blinkMesh?.morphTargetDictionary?.eyeBlinkLeft, iR = blinkMesh?.morphTargetDictionary?.eyeBlinkRight;
  const syncBlink = () => {
    if (blinkMesh && iL !== undefined) { blink.L.value = blinkMesh.morphTargetInfluences[iL]; blink.R.value = blinkMesh.morphTargetInfluences[iR ?? iL]; }
  };
  model.visible = false;
  scene.add(model);
  return (loaded[k] = { k, model, mixer, duration, syncBlink, U, clips: gltf.animations.map((c) => [c.name, +c.duration.toFixed(3), c.tracks.length]),
                        meshes: [], hasClosed: !!closedTex });
}
await Promise.all([loadVersion(1), loadVersion(2)]);
for (const L of Object.values(loaded)) L.model.traverse((o) => o.isMesh && L.meshes.push([o.name, o.material.name]));
info.versions = Object.fromEntries(Object.values(loaded).map((L) => [L.k, { clips: L.clips, meshes: L.meshes, closed: L.hasClosed }]));
const duration = Math.max(loaded[1].duration, loaded[2].duration);

// ---------- version switch ----------
const labels = { 1: document.getElementById('lab1'), 2: document.getElementById('lab2') };
const subtitle = document.getElementById('sub');
let clock = Number(Q.get('t') || 0);
function setMode(m) {
  mode = m;
  for (const k of ['1', '2']) {
    const L = loaded[k], on = mode.includes(k);
    L.model.visible = on;
    L.model.position.set(0, 0, 0);
    if (mode === '12') L.model.position.copy(RIGHT).multiplyScalar(k === '1' ? -SPREAD : SPREAD);
    labels[k].hidden = !(mode === '12') || SHOT;
  }
  const main = mode === '12' ? null : VERS[mode];
  Object.assign(stageU.uLookC, { value: main ? main.look.c : 1.07 });
  subtitle.textContent = mode === '12' ? 'v1 (ซ้าย) เทียบ v2 (ขวา) · CC5 Female Idle 2 · แสงตามฉากใน Blender'
                                        : `${VERS[mode].label} · CC5 Female Idle 2 · แสงตามฉากใน Blender`;
  document.querySelectorAll('#vers button').forEach((b) => b.classList.toggle('on', b.dataset.v === mode));
  fit();
  setTime(clock);
}
function setTime(t) {
  clock = t;
  for (const L of Object.values(loaded)) { L.mixer.setTime(t % L.duration); L.syncBlink(); }
}
document.querySelectorAll('#vers button').forEach((b) => { b.onclick = () => { setMode(b.dataset.v); }; });
setMode(mode);

// test / share hooks: ?az=90 (orbit degrees), &zoom=3, &focus=CC_Base_Head (bone to centre on; in side by side: of v2)
if (Q.has('focus') || Q.has('az') || Q.has('zoom')) {
  scene.updateMatrixWorld(true);
  const src = loaded[mode === '1' ? 1 : 2].model;
  const bone = Q.has('focus') ? src.getObjectByName(Q.get('focus')) : null;
  const c = bone ? bone.getWorldPosition(new THREE.Vector3()) : controls.target.clone();
  const off = camera.position.clone().sub(controls.target);
  off.applyAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(Number(Q.get('az') || 0)));
  controls.target.copy(c); camera.position.copy(c).add(off);
  camera.zoom = Number(Q.get('zoom') || 1); camera.updateProjectionMatrix();
  controls.update();
}

// ---------- UI ----------
let playing = !Q.has('paused') && !SHOT, speed = 1;
const playBtn = document.getElementById('play');
const scrub = document.getElementById('scrub');
const timeEl = document.getElementById('time');
const fmt = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
scrub.max = duration.toFixed(3);
function setPlaying(p) { playing = p; playBtn.textContent = p ? '❚❚' : '▶'; }
setPlaying(playing);
playBtn.onclick = () => setPlaying(!playing);
window.addEventListener('keydown', (e) => { if (e.code === 'Space') { e.preventDefault(); setPlaying(!playing); } });
scrub.addEventListener('input', () => setTime(Number(scrub.value)));
scrub.addEventListener('pointerdown', () => { scrub._wasPlaying = playing; setPlaying(false); });
scrub.addEventListener('pointerup', () => setPlaying(scrub._wasPlaying));
document.getElementById('speed').onchange = (e) => { speed = Number(e.target.value); };
const expEl = document.getElementById('exposure');
expEl.value = String(EXPOSURE);
expEl.oninput = (e) => { renderer.toneMappingExposure = Number(e.target.value); };
document.getElementById('shadow').onchange = (e) => { keyDir.castShadow = e.target.checked; };
document.getElementById('stage').onchange = (e) => { stage.visible = e.target.checked; };
document.getElementById('reset').onclick = () => { controls.reset(); controls.autoRotate = false; };
document.getElementById('spin').onclick = () => { controls.autoRotate = !controls.autoRotate; };
const panel = document.getElementById('panel');
if (window.innerWidth <= 720) panel.classList.add('collapsed');
document.getElementById('panelhead').onclick = () => panel.classList.toggle('collapsed');
document.getElementById('loading').remove();

// labels above the heads in side-by-side mode
const headPos = new THREE.Vector3();
function placeLabels() {
  if (mode !== '12' || SHOT) return;
  for (const k of ['1', '2']) {
    const head = loaded[k].model.getObjectByName('CC_Base_Head');
    if (!head) continue;
    head.getWorldPosition(headPos); headPos.y += 0.38; headPos.project(camera);
    labels[k].style.left = `${(headPos.x * 0.5 + 0.5) * window.innerWidth}px`;
    labels[k].style.top = `${(-headPos.y * 0.5 + 0.5) * window.innerHeight}px`;
  }
}

// ---------- loop ----------
const timer = new THREE.Timer();
let frames = 0;
renderer.setAnimationLoop((now) => {
  timer.update(now);
  const dt = Math.min(timer.getDelta(), 0.1);
  if (playing) setTime((clock + dt * speed) % duration);
  controls.update();
  placeLabels();
  renderer.render(scene, camera);
  if (!scrub.matches(':active')) scrub.value = clock.toFixed(3);
  timeEl.textContent = `${fmt(clock)} / ${fmt(duration)}`;
  if (++frames === 3) info.ready = true;
});
