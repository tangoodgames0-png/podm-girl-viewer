// PODM "Body type" app page: one character on a light studio stage with a bottom sheet (tabs, cards, Next).
// It loads the same files as the technical viewer (index.html / main.js): assets/podm_v*.glb + assets/scene_podm_v*.json,
// and uses the same lights and colour pipeline. Only the stage, the camera and the UI differ.
// ?v=1|2 start version  ?hair=bun|ponytail|bob|braids start hairstyle
// ?top=<key> &bottom=<key> &shoes=<key> &head=<key> &acc=<key>,<key>  outfit pieces to wear (keys of assets/outfits.json)
// test hooks: ?shot (no UI) &t=4.2 (fixed time in the animation) &az=30 (degrees) &focus=body|face|hair|tops|bottoms|shoes|head|acc
//   &speed=0.6 (idle speed, default VERS[..].speed)
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { hemOf, prepareCover, prepareMask, preparePush, tuckBottom, tuckCrop, tuckInner, tuckOn, prepareFront, markInner, prepareOver, liftKept, setOver, markBottom, prepareAbove, tuckShoes, prepareShoe, followShoes, installShoeDepth, shoeDepthStats, SHOE } from './tuck.js?v=65924854f8';

const Q = new URLSearchParams(location.search);
const SHOT = Q.has('shot');
if (Q.get('tuck') === '0') tuckOn.value = 0;                             // ?tuck=0: draw bottoms whole (no tuck mask), to compare
const info = (window.__info = { errors: [], ready: false, loaded: [], thumbs: 0 });
window.addEventListener('error', (e) => info.errors.push(String(e.message)));
window.addEventListener('unhandledrejection', (e) => info.errors.push(String((e.reason && e.reason.message) || e.reason)));
if (SHOT) document.body.classList.add('shot');

// the versions to show (same table as main.js): each has its own Blender look and world light strength.
// v2 was taken out on the user's request (2026-12-04). To show a version again, add its line back, e.g.
//   2: { glb: <v2 glb path>, scene: <v2 scene json path>, look: { c: 1.0, s: 1.0 }, label: 'v2' },
// speed: how fast the body plays its idle (1 = as made; the user found Idle_F_Toon too fast, 2026-12-04).
// Blinks always play at real speed. ?speed=0.6 to try another speed.
//
// Two characters (Body type tab): the girl (key '1', PODM_Girl v1) and the boy (key 'boy', PODM Boy v1). Each has its own
// catalog (assets/outfits.json / assets/outfits_male.json), hairstyles, colours and default outfit. ?body=boy starts with the
// boy. The boy's catalog file also says where his body is and whether it is there yet:
//   assets/outfits_male.json: { body: { glb, scene?, ready }, colors?: <colours list url>, default: {...}, items: [...] }
// While ready is false (or the file is missing) the boy's card is shown dimmed as "Coming soon" and nothing is loaded.
// His body only loads when his card is tapped. Test hooks while his files are not there: ?boyglb=<body glb> ?boycat=<catalog>.
const BOY_CAT_URL = Q.get('boycat') || 'assets/outfits_male.json?v=87ec26fac2';
const BOY_COLOR_LISTS = ['assets/colors_male.json?v=64078b0428'];                // (named here for the site build)
let boyCat = null;
try { const r = await fetch(BOY_CAT_URL); if (r.ok) boyCat = await r.json(); } catch (err) { /* no boy catalog: his card stays "Coming soon" */ }
const BODY = (boyCat && boyCat.body) || {};
const VERS = {
  1: { glb: 'assets/podm_v1.glb?v=f3a40fea31', scene: 'assets/scene_podm_v1.json?v=47910fb0e5', look: { c: 1.15, s: 1.05 }, label: 'v1', speed: 0.75,
    gender: 'girl', title: 'PODM Girl', short: 'Girl', ready: true },
  boy: { glb: Q.get('boyglb') || BODY.glb || 'assets/podm_boy_v1.glb?v=b3dc2e0118', scene: BODY.scene || null, look: { c: 1.15, s: 1.05 }, label: 'v1', speed: 0.75,
    gender: 'boy', title: 'PODM Boy', short: 'Boy', ready: !!Q.get('boyglb') || !!BODY.ready, lazy: true },
};
const CARDS = Object.keys(VERS);                                         // the Body type cards
const ORDER = CARDS.filter((k) => VERS[k].ready);                        // the bodies that exist
let current = Q.get('body') === 'boy' && VERS.boy.ready ? 'boy' : ORDER.includes(Q.get('v')) && !VERS[Q.get('v')].lazy ? Q.get('v') : '1';

// hairstyles of the Hair tab: the model's own hair first, then stand-alone hair files.
// A hair file = the character's armature (same bone names and rest pose as podm_v1.glb) + one skinned mesh with "Hair" in its
// material name, no animation. The page binds that mesh to the character's bones by name and hides the model's own hair.
// Bones that only the hair file has (the braid chains) are added under their parent bone in the character.
// A file that is missing or fails to load is left out of the tab (window.__info.hairMissing lists it).
// spring: bone chains that swing on their own (made by tools/braid_rig.py in Blender): each chain hangs from the head,
// follows its rest shape a little (stiffness), swings back slowly (drag), and is kept off the back by spheres
// (collider centres in the rest pose, three.js metres, fixed to the named CC_Base_ bone).
const BRAID_SPRING = {
  chains: ['Braid_L_', 'Braid_R_'], stiffness: 0.9, drag: 0.3, gravity: 0.45, hit: 0.028, r: 0.07,
  colliders: [
    ['NeckTwist01', 0.04, 0.905, -0.014], ['Spine02', 0.054, 0.902, -0.011], ['Spine02', 0.059, 0.893, -0.011],
    ['Spine02', 0.082, 0.889, -0.01], ['Spine02', 0.061, 0.885, -0.01], ['Spine02', 0.049, 0.861, -0.007],
    ['Spine02', 0.044, 0.842, -0.004], ['Spine02', 0.033, 0.821, -0.002],
    ['NeckTwist01', -0.025, 0.921, -0.01], ['Spine02', -0.05, 0.902, -0.011], ['Spine02', -0.057, 0.893, -0.011],
    ['Spine02', -0.061, 0.894, -0.011], ['Spine02', -0.055, 0.882, -0.01], ['Spine02', -0.046, 0.862, -0.007],
    ['Spine02', -0.039, 0.841, -0.005], ['Spine02', -0.032, 0.821, -0.002],
  ],
};
// HAIR r1 (user order): the girl wears the new Tripo hair; the hair inside her body file stays hidden ("ownHair: false"). The Tripo bun has its
// own id 'tripo_bun' (the id 'bun' always means the hair inside the body file). Bob: on hold (the user decides). The old
// ponytail/bob/braids files are in the backup only.
// Spring hair of the Tripo styles (user order: the new hair sways like the old braids). Colliders keep the chains out of the body:
// the head (skull, back of the head, cheeks/jaw), the neck, the shoulders and arms, the chest, plus the old braid list for the upper back.
const TRIPO_BODY_COLLIDERS = [
  ['Head', 0, 1.2, 0.005, 0.135], ['Head', 0, 1.19, -0.04, 0.15], ['Head', 0, 1.1, -0.06, 0.11], ['Head', 0.045, 1.075, 0.035, 0.075], ['Head', -0.045, 1.075, 0.035, 0.075],
  ['NeckTwist01', 0, 0.99, -0.015, 0.075], ['NeckTwist01', 0, 0.945, -0.02, 0.085],
  ['L_Clavicle', 0.11, 0.935, -0.01, 0.085], ['R_Clavicle', -0.11, 0.935, -0.01, 0.085],
  ['L_Upperarm', 0.155, 0.9, -0.005, 0.075], ['R_Upperarm', -0.155, 0.9, -0.005, 0.075],
  ['Spine02', 0, 0.9, 0.03, 0.11],
  ...BRAID_SPRING.colliders,
];
const TRIPO_SPRING = { maxAngle: Number(Q.get('smax') ?? 28) * Math.PI / 180, stiffness: Number(Q.get('sst') ?? 1.5), drag: Number(Q.get('sdr') ?? 0.4), gravity: Number(Q.get('sgr') ?? 0.45), hit: 0.028, r: 0.07, colliders: TRIPO_BODY_COLLIDERS };   // ?sst= ?sdr= ?sgr= tune the sway
// INTERIM (CEO, user order 7 Dec): the girl is back on her ORIGINAL hairs while the Tripo hair is redone (carved versions later). Bun = the hair inside
// the body file (id 'bun', default), Ponytail / Braids = the 4 Dec files with the springs they had. The Tripo files (hair_girl_*.glb) stay on disk, unused.
// Bob: still on hold (not listed). Colour maps: assets/colors.json = the one from before the Tripo hair (the Tripo maps are in colors.tripo_girl.json).
const GIRL_HAIRS = [
  { id: 'bun', label: 'Bun', glb: 'assets/hair_bun_HatOn.glb?v=0c2ceb355e' },   // the bun as a separate copy with HatOn (replaces the hair in the body file once loaded)
  { id: 'ponytail', label: 'Ponytail', glb: 'assets/hair_ponytail.glb?v=efeb489d5d' },
  { id: 'braids', label: 'Braids', glb: 'assets/hair_braids.glb?v=a571c713c0', spring: BRAID_SPRING },
  { id: 'bob_tripo', label: 'Bob', glb: 'assets/hair_girl_bob_tripo.glb?v=e3bd6414d7', hatOffset: {"matrix":[1.01657613,0.0008543,-0.00008421,0,-0.00076741,0.9075114,-0.05736996,0,0.00002334,0.06699209,0.96141707,0,0.00168479,0.04007676,0.00342228,1]} },
  { id: 'high_ponytail', label: 'High Ponytail', glb: 'assets/hair_girl_high_ponytail.glb?v=a5c4ad1e0f', hatOffset: {"matrix":[1.01657613,0.0008543,-0.00008421,0,-0.00076741,0.9075114,-0.05736996,0,0.00002334,0.06699209,0.96141707,0,0.00173154,0.04007676,0.00342228,1]} },
  { id: 'girl3_braids', label: 'Braids 2', glb: 'assets/hair_girl3_braids.glb?v=3f8cf49939', hatOffset: {"matrix":[1.01657613,0.0008543,-0.00008421,0,-0.00076741,0.9075114,-0.05736996,0,0.00002334,0.06699209,0.96141707,0,-0.00153195,0.04007676,0.00342228,1]} },
];
// The boy: his own hair (id 'bun' always means "the hair that is in the body file") and whatever his catalog lists under
// "hairs" ({ id, label, glb?, spring? } like the girl's). A boy catalog with no "hairs" gives him his own hair only.
// "ownHair": false in the catalog = his own hair is hidden, only the listed styles are offered; "defaultHair" = the one he starts with.
const BOY_OWN_HAIR = !(boyCat && boyCat.ownHair === false);
const BOY_HAIRS = [...(BOY_OWN_HAIR ? [{ id: 'bun', label: 'Original' }] : []), ...((boyCat && boyCat.hairs) || []).filter((h) => h && h.id && h.id !== 'bun')];
let HAIRS = GIRL_HAIRS;                                                  // the hairstyles of the character on stage
info.hairs = ['bun']; info.hairMissing = [];

// outfit pieces (contract: Shared\PODM_Production\PLAN.md section 5). assets/outfits.json lists them:
//   { default: { top, bottom, shoes }, items: [{ key, slot, name, glb, thumb, hide: [Skin_<zone>...], spring?, conflicts? }] }
// A piece file = the character's armature + the piece's skinned meshes; it is bound to the character's bones by name like a
// hair file. One piece per slot (top, bottom, shoes, head, acc:neck|hands|wrists|back|waist). The body is one mesh split
// into skin zones (materials Skin_<zone>); a zone that a worn piece covers in every frame is hidden, so no skin pokes through.
// Without the catalog (an older model with the outfit inside) the page works as before.
const OUTFITS_URL = Q.get('girlcat') || 'assets/outfits.json?v=32183324fa';
const TAB_SLOTS = { tops: (s) => s === 'top' || s === 'outer', bottoms: (s) => s === 'bottom', shoes: (s) => s === 'shoes', head: (s) => s === 'head', acc: (s) => s.startsWith('acc:') };
const OPTIONAL_TABS = ['head', 'acc', 'shoes'];                                   // these can be empty ("None")
let catalog = null;
info.outfit = []; info.outfitErrors = [];

// hair and eye colours (made by PODM Blender, Shared\PODM_Production\web\colors). assets/colors.json lists them:
//   { hair: [{ id, name, default?, swatch: {mid, light, shadow}, maps: { 'podm_v1.glb': { PODM_Hair: 'assets/...', 'Skin_*': ... },
//     'hair_bob.glb': {...} } }], eye: [{ id, name, default?, swatch: {mid, rim}, maps: { 'podm_v1.glb': { PODM_Eye: ... } } }] }
// A colour swaps the colour picture of the named materials ('Skin_*' = every material starting with Skin_: the brows are on
// the skin picture). The default colour is the model's own picture. ?hairColor=<id>&eyeColor=<id> picks them from the address.
const COLORS_URL = 'assets/colors.json?v=ae5f56d31a';
let colorList = null;
let look = { hair: null, eye: null };                                    // the chosen colours of the character on stage
const colorLoading = { hair: false, eye: false };
info.colors = look;

// Everything that differs per character, kept apart so that switching the Body type switches all of it at once. The page
// variables catalog / colorList / HAIRS / look / thumbs.hair / TABS always mirror the character on stage (useProfile);
// code that works on one given character reads its profile with profOf(L) so that a background job cannot mix them up.
const PROF = {
  girl: { catalog: null, colorList: null, hairs: GIRL_HAIRS, look, thumbHair: {}, hairsLoaded: info.hairs, wantHair: null, ownHair: true, defaultHair: null },
  boy: { catalog: null, colorList: null, hairs: BOY_HAIRS, look: { hair: null, eye: null }, thumbHair: {}, hairsLoaded: ['bun'], wantHair: null, ownHair: BOY_OWN_HAIR,
    defaultHair: BOY_OWN_HAIR ? null : (boyCat && boyCat.defaultHair) || (BOY_HAIRS[0] && BOY_HAIRS[0].id) || null },
};
const profOf = (L) => PROF[VERS[L.k].gender];

const $ = (id) => document.getElementById(id);
const app = $('app'), canvas = $('c'), sheet = $('sheet'), grid = $('grid'), nextBtn = $('next'), faceBtn = $('face'), wholeBtn = $('whole'), pill = $('pill');
const rad = THREE.MathUtils.degToRad, clamp = THREE.MathUtils.clamp, TAU = Math.PI * 2;

// ---------- renderer (see-through canvas: the studio wall and floor are the page background) ----------
// Blender renders with AgX + a "look"; three.js only has plain AgX, so a small look goes on top (same as main.js).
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
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, stencil: true });
installShoeDepth(renderer);
// sharpness follows the device: start at 1.5x (phones are 3x), then the frame loop lowers it when frames get slow and raises it again when smooth
const DPR_MAX = Math.min(Number(Q.get('dprmax')) || window.devicePixelRatio || 1, 2);   // ?dprmax=2 acts like a phone screen (test)
// SPECK FIX (CEO, 7 Dec): white scratch specks on dark cloth at phone size are mip bleed (white UV charts into black ones), strongest when the
// canvas is drawn at 1x on a 2x/3x screen. So the sharpness now starts at the full min(devicePixelRatio, 2) and the slow-frame step-down stops at
// 1.5 (not 1). ?pr=1 = the old behaviour (start 1.5, may fall to 1, no gamma mips); ?mip=0 only switches the mip change off.
const PR_OFF = Q.get('pr') === '1';
const DPR_FLOOR = PR_OFF ? 1 : Math.min(DPR_MAX, 1.5);
let dpr = SHOT ? DPR_MAX : Math.min(DPR_MAX, Number(Q.get('dpr')) || (PR_OFF ? 1.5 : DPR_MAX));
renderer.setPixelRatio(dpr);
renderer.setClearColor(0x000000, 0);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.CustomToneMapping;
renderer.shadowMap.enabled = true;
renderer.debug.checkShaderErrors = false;   // no blocking shader-log reads (compile errors still show in the console)
renderer.shadowMap.type = THREE.PCFShadowMap;
RectAreaLightUniformsLib.init();
const scene = new THREE.Scene();

// phones cannot hold ten 4K textures: larger pictures are scaled down there (?tex=4096 to force)
const SMALL = window.matchMedia('(pointer: coarse)').matches || Math.min(screen.width, screen.height) < 700;
const MAX_TEX = Number(Q.get('tex')) || (SMALL ? 1024 : 4096);   // 7 Dec perf: 1024 on phones (same look at phone size, measured: mean difference <= 0.23 of 255, 0% of pixels over 16); ?tex=2048 for the old cap
const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
function limitTexture(tex) {
  const img = tex.image;
  if (img && Math.max(img.width, img.height) > MAX_TEX) {
    const s = MAX_TEX / Math.max(img.width, img.height);
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, c.width, c.height);
    if (img.close) img.close();
    tex.image = c; tex.needsUpdate = true;
  }
  tex.anisotropy = aniso;
}
// Garment pictures: the mip levels are made in sRGB (picture) space, like the canvas does, not in linear light. Averaging a white and a black
// texel in linear light gives 188 (light grey) instead of 128, which is what bleeds white from neighbouring charts into black cloth.
// Levels are built once per picture (canvas, half size each step), uploaded with the picture, then dropped.
const DBG_TEXF = Q.has('debug') && Q.get('texf') || null;
const SRGB_MIPS = Q.get('mip') !== '0' && !PR_OFF;
function srgbMips(tex, cap = Infinity) {
  if (!SRGB_MIPS || tex.mipmaps.length || tex.colorSpace !== THREE.SRGBColorSpace) return;
  const img = tex.image;
  if (!img || !img.width || !img.height) return;
  const levels = [img]; let w = img.width, h = img.height, cur = img;
  while ((w > 1 || h > 1) && levels.length <= cap) {
    w = Math.max(1, w >> 1); h = Math.max(1, h >> 1);
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d'); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    g.drawImage(cur, 0, 0, w, h);
    levels.push(c); cur = c;
  }
  tex.mipmaps = levels; tex.generateMipmaps = false; tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.onUpdate = () => { tex.mipmaps = []; tex.generateMipmaps = true; tex.onUpdate = null; };
  tex.needsUpdate = true;
}

// Catalog "texFilter" on one item (base colour map only): "nomip" = no mip levels, linear filter, max anisotropy (thin UV islands without a gutter bleed their
// neighbours into the mips: Varsity Navy jacket, E2CB); "mipcap:N" = only the first N mip levels (sRGB-space), nearest level. ?debug&texf=<value> forces it on every worn piece for tests.
function texFilter(tex, mode) {
  if (mode === 'nomip') {
    tex.mipmaps = []; tex.generateMipmaps = false; tex.minFilter = THREE.LinearFilter; tex.anisotropy = renderer.capabilities.getMaxAnisotropy(); tex.needsUpdate = true;
  } else if (/^mipcap:d+$/.test(mode)) {
    tex.mipmaps = []; tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.onUpdate = null;
    srgbMips(tex, Number(mode.split(':')[1])); tex.anisotropy = renderer.capabilities.getMaxAnisotropy(); tex.needsUpdate = true;
  }
}

// Blender (Z-up) -> three.js (Y-up): (x, y, z) -> (x, z, -y), same mapping as the glTF exporter
const B2T = new THREE.Matrix4().set(1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1);
const fromBlender = (rows) => B2T.clone().multiply(new THREE.Matrix4().set(...rows.flat()));
const bvec = (v) => new THREE.Vector3(v[0], v[2], -v[1]);
const lin = (c) => new THREE.Color().setRGB(c[0], c[1], c[2], THREE.LinearSRGBColorSpace);

// ---------- per-material patch (same as main.js): look + world light strength, warm skin wrap, v2 closed-eye picture ----------
// TONE FIX (boy only, user decision): the studio rim lights are orange (Ref_Rim_Warm 1,.58,.24), so near-black cloth shows their colour
// (a neutral grey 40 turns brown, 85,63,41). For the boy's CLOTH only (outfit pieces), and only where the cloth's own colour is dark,
// the lit colour is rebuilt as <cloth colour> x <brightness of the lit result>: the cloth keeps its own hue and the light's brightness,
// only the light's orange cast is taken away. Skin, hair, eyes, bright cloth and the whole girl are not touched (her shader is unchanged).
// ?tone=0 switches it off. Tuning: ?tn= how much (0..1), ?tlo= ?thi= the albedo range it fades out over, ?tg= gain on dark cloth.
const TONE = { uNeutral: { value: Q.get('tone') === '0' ? 0 : Number(Q.get('tn') ?? 1) }, uDarkLo: { value: Number(Q.get('tlo') ?? 0.05) },
  uDarkHi: { value: Number(Q.get('thi') ?? 0.22) }, uDarkGain: { value: Number(Q.get('tg') ?? 1) } };
// hair is matte (user 7 Dec: the dark-brown hair was too shiny). ?hr= roughness, ?hs= specular strength to tune.
const HAIR_ROUGH = Number(Q.get('hr') ?? 0.85), HAIR_SPEC = Number(Q.get('hs') ?? 0.3);
function matteHair(m) {
  if (!/(^|_)Hair$/i.test(m.name) || Q.get('matte') === '0') return;     // ?matte=0 = the old shiny hair, for before/after pictures
  m.roughnessMap = null;                                                   // the file's roughness picture had glossy spots
  m.roughness = Math.max(m.roughness ?? 0.5, HAIR_ROUGH);
  if ('specularIntensity' in m) m.specularIntensity = Math.min(m.specularIntensity ?? 1, HAIR_SPEC);
  if ('envMapIntensity' in m) m.envMapIntensity = Math.min(m.envMapIntensity ?? 1, 0.6);
}
function patchMaterial(m, U, extra, cloth = false) {
  matteHair(m);
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U);
    if (cloth) Object.assign(s.uniforms, TONE);
    s.fragmentShader = 'uniform float uAmb;\n' + (cloth ? 'uniform float uNeutral; uniform float uDarkLo; uniform float uDarkHi; uniform float uDarkGain;\n' : '') + s.fragmentShader.replace('#include <lights_fragment_end>',
      '#include <lights_fragment_end>\n reflectedLight.indirectDiffuse *= uAmb;' +
      (/Skin/i.test(m.name) ? '\n reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(0.10, 0.035, 0.02);' : ''));
    if (cloth) s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', `
      { vec3 lw = vec3( 0.2126, 0.7152, 0.0722 );
        float la = dot( diffuseColor.rgb, lw );
        float dark = 1.0 - smoothstep( uDarkLo, uDarkHi, la );
        float lo = dot( outgoingLight, lw );
        vec3 tint = ( diffuseColor.rgb + 0.01 ) / ( la + 0.01 );
        outgoingLight = mix( outgoingLight, tint * lo, uNeutral * dark );
        outgoingLight *= mix( 1.0, uDarkGain, uNeutral * dark ); }
      #include <opaque_fragment>`);
    if (extra) extra(s);
  };
  // the skin zones are copies of one skin material: one shader program for all of them
  m.customProgramCacheKey = () => `podm-${/^Skin_/.test(m.name) ? 'Skin_zone' : m.name}-${extra ? 'x' : ''}${cloth ? 'c' : ''}`;
  m.needsUpdate = true;
}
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
// v2 eyeball turns lash-line dark as the lids close (same as main.js / Blender V2_ClosedDark): no white sliver at the corner
function eyeDarkPatch(eb) {
  return (s) => {
    Object.assign(s.uniforms, { eyeBlink: eb });
    s.fragmentShader = 'uniform float eyeBlink;\n' + s.fragmentShader
      .replace('#include <map_fragment>', '#include <map_fragment>\n float eyeDark = smoothstep( 0.82, 0.97, eyeBlink );\n diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.016, 0.006, 0.004 ), eyeDark );')
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n reflectedLight.directSpecular *= 1.0 - eyeDark; reflectedLight.indirectSpecular *= 1.0 - eyeDark;');
  };
}

// ---------- loading UI ----------
const loadingEl = $('loading'), prog = $('prog'), loadTxt = $('loadtxt');
function fail(err) {
  info.errors.push(String((err && err.message) || err));
  loadingEl.classList.remove('done');
  prog.parentElement.hidden = true;
  loadTxt.textContent = 'Could not load the character. Check the connection and reload.';
}

let metas = {};
try {
  await Promise.all([...ORDER.filter((k) => VERS[k].scene).map(async (k) => {
    const r = await fetch(VERS[k].scene);
    if (!r.ok) throw new Error(`${VERS[k].scene}: ${r.status}`);
    metas[k] = await r.json();
  }), (async () => {                                                    // optional: no catalog = the outfit inside the model
    try {
      const r = await fetch(OUTFITS_URL);
      if (r.ok) PROF.girl.catalog = await r.json();
    } catch (err) { info.outfitErrors.push(`catalog: ${(err && err.message) || err}`); }
  })(), (async () => {                                                  // optional: no list = no colour choice
    try {
      const r = await fetch(COLORS_URL);
      if (r.ok) PROF.girl.colorList = await r.json();
    } catch (err) { info.errors.push(`colours: ${(err && err.message) || err}`); }
  })(), (async () => {                                                  // the boy's colours: only when his catalog names a list
    if (!boyCat || !boyCat.colors) return;
    try {
      const r = await fetch(boyCat.colors);
      if (r.ok) PROF.boy.colorList = await r.json();
    } catch (err) { info.errors.push(`boy colours: ${(err && err.message) || err}`); }
  })()]);
  let draft = null;
  for (const [g, list] of [['girl', GIRL_HAIRS], ['boy', BOY_HAIRS]]) {
    const d = (draft && draft[g]) || {};
    for (const h of [...((g === 'girl' && PROF.girl.catalog && PROF.girl.catalog.hairs) || []), ...(d.hairs || [])]) {
      const i = list.findIndex((x) => x.id === h.id); if (i >= 0) list[i] = h; else list.push(h);
    }
    for (const c of (PROF[g].colorList && PROF[g].colorList.hair) || []) if (d.colors && d.colors[c.id]) c.maps = { ...c.maps, ...d.colors[c.id] };
  }
  // a body with no scene file of its own is lit like the girl's (same stage), without her closed-eye picture
  for (const k of ORDER) if (!metas[k]) { const { head_closed, ...rest } = metas['1']; metas[k] = rest; }
} catch (err) { fail(err); throw err; }
// the boy's catalog: the empty one when his file is missing or has no pieces yet (his tabs then say "Coming soon")
PROF.boy.catalog = boyCat ? { ...boyCat, default: boyCat.default || {}, items: boyCat.items || [] } : { default: {}, items: [] };
// "pending": true = a placeholder entry (the piece's file is not in yet): not offered unless ?hats=1
for (const g of Object.keys(PROF)) if (PROF[g].catalog) PROF[g].catalog.items = PROF[g].catalog.items.filter((it) => !it.pending || Q.has('hats'));
function initLook(P, fromAddress) {                                      // the colour of each kind: from the address (only for the character that starts), else the default
  for (const kind of ['hair', 'eye']) {
    const q = fromAddress && kind !== 'eye' ? Q.get(`${kind}Color`) : null, list = (P.colorList && P.colorList[kind]) || [];  // eye colour choice removed (user 7 Dec): always the default eyes
    P.look[kind] = list.some((c) => c.id === q) ? q : (list.find((c) => c.default) || list[0] || {}).id || null;
    if (kind === 'hair' && list.some((c) => c.id === q)) P.hairPicked = true;
  }
}
const START = VERS[current].gender;
for (const g of Object.keys(PROF)) initLook(PROF[g], g === START);
catalog = PROF[START].catalog; colorList = PROF[START].colorList;        // the character on stage (useProfile)
HAIRS = PROF[START].hairs; look = PROF[START].look; info.colors = look; info.hairs = PROF[START].hairsLoaded;
const meta = metas[current];
const FLOOR_Y = meta.floor_z || 0;
const T = bvec(meta.target);

// ---------- lights: Blender area lights -> RectAreaLight (same size, power -> radiance), the floor shadow has its own light ----------
// The Blender scene was lit for a black background. The bright app stage needs a softer, brighter character: more exposure,
// more fill and world light, less orange rim. ?exposure=0.64&amb=0&m_Ref_Fill=1&m_Ref_Rim_Warm=1 gives the plain Blender values back.
const STAGE = { exposure: 0.85, amb: 0.3, lights: { Ref_Key: 1, Ref_Fill: 1.6, Ref_Rim_Warm: 0.35, Ref_Rim_Back: 1, Ref_Top: 1, Ref_Bounce: 1 } };
const AMB_ADD = Number(Q.get('amb') ?? STAGE.amb);                    // added to the world light strength of each version
renderer.toneMappingExposure = Number(Q.get('exposure') || STAGE.exposure);
const KEY_SHADOW_SHARE = 0.45;
const STAGE_LIGHTS = {};
for (const L of meta.lights) {
  const w = L.size, h = L.size_y;
  const mul = Number(Q.get(`m_${L.name}`) || (STAGE.lights[L.name] ?? 1));
  const radiance = (L.energy * mul) / (Math.PI * w * h);             // Cycles: L = P / (pi * A)
  const rect = new THREE.RectAreaLight(lin(L.color), radiance, w, h);
  fromBlender(L.matrix).decompose(rect.position, rect.quaternion, new THREE.Vector3());
  scene.add(rect); STAGE_LIGHTS[L.name] = { rect, c0: rect.color.clone() };
  if (L.name === 'Ref_Key') {
    const d = rect.position.distanceTo(T);
    const dir = new THREE.DirectionalLight(lin(L.color), radiance * KEY_SHADOW_SHARE * (w * h) / (d * d));
    rect.intensity = radiance * (1 - KEY_SHADOW_SHARE);
    dir.position.copy(rect.position); dir.target.position.copy(T);
    dir.castShadow = false;
    // soft floor shadow (user choice): a shadow-only light from almost straight above, so a soft pool sits under her
    // feet; its own intensity is next to nothing, the lighting is unchanged
    const sh = new THREE.DirectionalLight(0xffffff, 1e-6);
    sh.position.set(T.x + 0.25, T.y + 5, T.z + 0.6); sh.target.position.copy(T); sh.castShadow = true;
    Object.assign(sh.shadow.camera, { left: -1.2, right: 1.2, top: 1.2, bottom: -1.2, near: 0.5, far: 10 });
    sh.shadow.mapSize.set(1024, 1024); sh.shadow.bias = -0.0004; sh.shadow.normalBias = 0.02; sh.shadow.radius = 14; sh.shadow.blurSamples = 24;
    scene.add(sh, sh.target);
    scene.add(dir, dir.target);
  }
}
const AMBIENT = new THREE.AmbientLight(lin(meta.ambient.color), Math.PI);   // strength is per material (uAmb): v1 0.15, v2 0.4
scene.add(AMBIENT);
// BACK-LIGHT FIX (boy only, CEO-approved): the two rim lights behind the character are orange (Ref_Rim_Warm 1,.58,.24; Ref_Rim_Back 1,.78,.52) and the
// world light is warm, so light greys and whites read beige from the back (az 160-180). For the boy view the rim lights (and a share of the
// world light) are turned to a neutral of the same brightness; the front key/fill lights are not touched. The girl keeps the Blender colours.
// ?bk=0 switches it off. Tuning: ?bk= how far the rim lights go to neutral (0..1), ?bka= how far the world light does.
const BACKFIX = { rim: Q.get('bk') === '0' ? 0 : Number(Q.get('bk') ?? 1), amb: Q.get('bk') === '0' ? 0 : Number(Q.get('bka') ?? 0.5) };
// the girl too (QC2A-02, CEO 7 Dec): ?gbk= / ?gbka= her two strengths (default 1 / 0.25; ?gbk=0 and ?gbka=0 give her Blender colours back); ?gtone=0 = no dark-cloth tone fix on her cloth
const GIRL_BACK = { rim: Number(Q.get('gbk') ?? 1), amb: Number(Q.get('gbka') ?? 0.25) }, GIRL_TONE = Q.get('gtone') !== '0';
const AMB0 = AMBIENT.color.clone();
function setBackLight(g) {
  const B = g === 'boy' ? BACKFIX : GIRL_BACK, on = B.rim > 0 || B.amb > 0;
  const grey = (c, k) => { const y = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b; return c.clone().lerp(new THREE.Color(y, y, y), k); };
  for (const n of ['Ref_Rim_Warm', 'Ref_Rim_Back']) if (STAGE_LIGHTS[n]) STAGE_LIGHTS[n].rect.color.copy(on ? grey(STAGE_LIGHTS[n].c0, B.rim) : STAGE_LIGHTS[n].c0);
  AMBIENT.color.copy(on ? grey(AMB0, B.amb) : AMB0);
}
setBackLight(VERS[current].gender);

// ---------- floor: only the shadow is drawn, plus a soft contact shadow under the feet ----------
const ground = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), new THREE.ShadowMaterial({ color: 0x5b4127, opacity: 0.22 }));
ground.material.toneMapped = false;
ground.rotation.x = -Math.PI / 2; ground.position.y = FLOOR_Y; ground.receiveShadow = true;
const blobTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.55, 'rgba(255,255,255,.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
})();
const blob = new THREE.Mesh(new THREE.PlaneGeometry(1, 1),
  new THREE.MeshBasicMaterial({ map: blobTex, color: 0x4a3420, transparent: true, opacity: 0.42, depthWrite: false, toneMapped: false }));
blob.rotation.x = -Math.PI / 2; blob.position.set(0, FLOOR_Y + 0.002, 0.02); blob.scale.set(0.74, 0.42, 1); blob.renderOrder = 1;
scene.add(ground, blob);

// ---------- optional backdrop (PODM Scene): the dressing room, OFF by default (user order 7 Dec: "remove the backdrop, keep it as an option") ----------
// A round button at the top right turns it on/off; the choice is kept in localStorage ('podm_room') and in the address (?scene=dressing_room_v1; ?scene=none or no ?scene = off).
// The file is only downloaded when the room is on (first tap, or a saved choice / ?scene= at start).
// glb origin = rug top = the character's floor (placed 2 mm under the floor shadow plane); unlit baked colours (toneMapped off); it turns with the camera (group.rotation.y = view.az)
const SCENE_DIM = Math.min(1.2, Math.max(0.3, Number(Q.get('scenedim') ?? 1)));
const SCENE_FILES = { dressing_room_v1: 'assets/scene_dressing_room_v1.glb?v=f0869c465d' };   // the backdrops the app knows
const ROOM_ID = 'dressing_room_v1';
const lsGet = (k) => { try { return localStorage.getItem(k); } catch (err) { return null; } };
const SCENE_PARAM = Q.get('scene');
const SCENE_ID = SCENE_PARAM !== null && Object.hasOwn(SCENE_FILES, SCENE_PARAM) ? SCENE_PARAM : ROOM_ID;   // which backdrop to load
let roomOn = SCENE_PARAM !== null ? Object.hasOwn(SCENE_FILES, SCENE_PARAM) : lsGet('podm_room') === '1';  // the address wins over the saved choice
let backdrop = null, backdropP = null;
// Loads in the background (not awaited): the character never waits for the room. With ?shot (pictures for QC) it is awaited, so the first picture has the room.
function loadBackdrop() { return backdropP ||= loadBackdropNow(); }
async function loadBackdropNow() {
  try {
    const f = SCENE_FILES[SCENE_ID];
    const g = await gltfLoader.loadAsync(f.includes('?') ? f : f + '?v=' + Date.now());
    g.scene.traverse((o) => { if (o.isMesh) { o.castShadow = o.receiveShadow = false; for (const m of [].concat(o.material)) { m.toneMapped = false; m.fog = false; if (m.color) m.color.setScalar(SCENE_DIM); } } });   // SCENE_DIM: the room a touch darker so the character, whose light is untouched, keeps its separation (?scenedim=)
    backdrop = new THREE.Group(); backdrop.add(g.scene); backdrop.position.y = FLOOR_Y - 0.002; backdrop.name = 'backdrop_' + SCENE_ID; scene.add(backdrop);
    backdrop.visible = roomOn;
  } catch (err) { backdropP = null; info.errors.push(`scene ${SCENE_ID}: ${(err && err.message) || err}`); }
}

// ---------- models ----------
const loaded = {};
const geoBox = (mesh) => {
  if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
  return mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld);
};

// the outfit is one mesh: find its separate pieces (top, shorts, shoes) so each tab can frame and picture its own piece
function splitOutfit(mesh, height) {
  const pos = mesh.geometry.attributes.position, idx = mesh.geometry.index.array, nv = pos.count;
  const first = new Map(), weld = new Uint32Array(nv);                 // vertices at the same place count as one
  for (let i = 0; i < nv; i++) {
    const k = `${Math.round(pos.getX(i) * 1e5)},${Math.round(pos.getY(i) * 1e5)},${Math.round(pos.getZ(i) * 1e5)}`;
    let j = first.get(k);
    if (j === undefined) { first.set(k, i); j = i; }
    weld[i] = j;
  }
  const parent = new Uint32Array(nv).map((_, i) => i);
  const find = (x) => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  for (let t = 0; t < idx.length; t += 3) {
    const a = find(weld[idx[t]]);
    parent[find(weld[idx[t + 1]])] = a; parent[find(weld[idx[t + 2]])] = a;
  }
  const pieces = new Map(), v = new THREE.Vector3();
  for (let t = 0; t < idx.length; t += 3) {
    const r = find(weld[idx[t]]);
    let p = pieces.get(r);
    if (!p) pieces.set(r, (p = { tris: [], box: new THREE.Box3() }));
    p.tris.push(idx[t], idx[t + 1], idx[t + 2]);
    for (let n = 0; n < 3; n++) p.box.expandByPoint(v.fromBufferAttribute(pos, idx[t + n]));
  }
  const parts = { tops: null, bottoms: null, shoes: null };
  for (const p of pieces.values()) {
    const cy = (p.box.min.y + p.box.max.y) / 2 - FLOOR_Y;
    const slot = cy >= height * 0.5 ? 'tops' : cy >= height * 0.2 ? 'bottoms' : 'shoes';
    if (!parts[slot]) parts[slot] = { tris: [], box: new THREE.Box3() };
    for (const i of p.tris) parts[slot].tris.push(i);
    parts[slot].box.union(p.box);
  }
  for (const [slot, part] of Object.entries(parts)) {
    if (!part) continue;
    const g = new THREE.BufferGeometry();
    for (const [name, attr] of Object.entries(mesh.geometry.attributes)) g.setAttribute(name, attr);
    g.setIndex(part.tris);
    const m = new THREE.SkinnedMesh(g, mesh.material);
    m.position.copy(mesh.position); m.quaternion.copy(mesh.quaternion); m.scale.copy(mesh.scale);
    m.bind(mesh.skeleton, mesh.bindMatrix);
    m.frustumCulled = false; m.visible = false;
    mesh.parent.add(m);
    parts[slot] = { mesh: m, box: part.box.applyMatrix4(mesh.matrixWorld) };
  }
  return parts;
}

// same loader setup as main.js: plain and Draco-compressed GLBs both load (the decoder ships with three in node_modules)
const gltfLoader = new GLTFLoader().setDRACOLoader(new DRACOLoader().setDecoderPath('./vendor/draco/'));
if (roomOn && SHOT) await loadBackdrop();                              // pictures for QC: the room is there from the first frame; in the app it comes after the first picture (see the render loop)
// Background files (the other hairstyles, the other body) load with low network priority (the tap on a card, the pieces and the character come first)
// and only after the first picture, so they never slow down the start. With ?shot nothing is held back (pictures for QC).
let readyResolve; const readyP = new Promise((r) => { readyResolve = r; });
let bgGate = null;                                                       // one wait for everything in the background: ready + a short pause + an idle moment
function bgReady(ms) {
  if (SHOT) return Promise.resolve();
  return bgGate ||= (async () => {
    await readyP;
    await new Promise((r) => setTimeout(r, ms));
    if (window.requestIdleCallback) await new Promise((r) => window.requestIdleCallback(r, { timeout: 2000 }));
  })();
}
async function loadGlb(url, onProgress, low) {
  if (!low) return gltfLoader.loadAsync(url, onProgress);
  const r = await fetch(url, { priority: 'low' });
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return gltfLoader.parseAsync(await r.arrayBuffer(), url.slice(0, url.lastIndexOf('/') + 1));
}
async function loadVersion(k, onProgress, low) {
  const V = VERS[k], M = metas[k];
  const gltf = await loadGlb(V.glb, (e) => onProgress && onProgress(Math.min(1, e.loaded / (M.glb_bytes || e.total || Infinity))), low);
  const model = gltf.scene;
  const U = { uLookC: { value: V.look.c }, uLookS: { value: V.look.s }, uAmb: { value: (M.ambient ? M.ambient.strength : 0) + AMB_ADD } };
  const blink = { L: { value: 0 }, R: { value: 0 } };
  let closedTex = null, blinkMesh = null, outfit = null, hair = null; const eyeDarks = [];
  if (M.head_closed) {
    closedTex = await new THREE.TextureLoader().loadAsync(`assets/${M.head_closed}`);
    closedTex.colorSpace = THREE.SRGBColorSpace; closedTex.flipY = false;
    limitTexture(closedTex);
  }
  const textures = new Set(), meshes = [], zones = {};
  model.traverse((o) => {
    if (!o.isMesh) return;
    meshes.push(o);
    if (/^Skin_/.test(o.material.name)) (zones[o.material.name] ||= []).push(o);
    o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false;
    const m = o.material;
    if (m.map) textures.add(m.map);
    const isHead = closedTex && m.name === 'PODM_Skin_Head';
    if (closedTex && m.name === 'PODM_Eye' && o.morphTargetInfluences && o.morphTargetInfluences.length) {
      const eb = { value: 0 }; o.material = m.clone(); o.material.name = m.name;   // own blink weight per eye
      patchMaterial(o.material, U, eyeDarkPatch(eb)); eyeDarks.push([o, eb]);
      return;
    }
    patchMaterial(m, U, isHead ? closedEyePatch(closedTex, blink) : null);
    if (isHead) blinkMesh = o;
    if (/Outfit/i.test(m.name) && o.isSkinnedMesh) outfit = o;
    if (/Hair/i.test(m.name) || /Hair/i.test(o.name)) hair = o;
  });
  for (const t of textures) limitTexture(t);
  const skin = mergeSkinZones(zones, meshes);

  // measurements in the rest pose (before the animation moves anything)
  model.visible = false;
  scene.add(model);
  model.updateMatrixWorld(true);
  const all = new THREE.Box3();
  for (const o of meshes) all.union(geoBox(o));
  const height = all.max.y - FLOOR_Y;
  const headBone = model.getObjectByName('CC_Base_Head');
  const headBox = hair ? geoBox(hair) : new THREE.Box3(new THREE.Vector3(-0.18, all.max.y - 0.42, -0.2), new THREE.Vector3(0.18, all.max.y, 0.17));
  const headC = headBox.getCenter(new THREE.Vector3()), headS = headBox.getSize(new THREE.Vector3());
  const headOff = headBone ? headC.clone().sub(headBone.getWorldPosition(new THREE.Vector3())) : null;
  const parts = outfit ? splitOutfit(outfit, height) : {};
  const part = (slot, kh, pol) => {
    const p = parts[slot];
    if (!p) return null;
    const c = p.box.getCenter(new THREE.Vector3()), s = p.box.getSize(new THREE.Vector3());
    return { c, h: s.y * kh, w: s.x * 1.9, pol: rad(pol) };
  };
  const focus = {
    body: { c: new THREE.Vector3(0, FLOOR_Y + height * 0.5, 0), h: height * 1.16, w: 0.8, pol: rad(85) },
    face: { c: headC.clone(), h: headS.y * 1.7, w: headS.x * 1.55, pol: rad(88) },
    // head and shoulders, so long styles (braids, ponytail) fit too
    hair: { c: headC.clone().add(new THREE.Vector3(0, -headS.y * 0.32, 0)), h: headS.y * 2.45, w: headS.x * 2.6, pol: rad(86) },
    tops: part('tops', 2.2, 86), bottoms: part('bottoms', 3.5, 85), shoes: part('shoes', 3.6, 70),
  };
  // until a piece is worn: the usual place of each slot on the body
  const band = (y0, y1, kh, w, pol) => ({ c: new THREE.Vector3(0, FLOOR_Y + height * (y0 + y1) / 2, 0), h: height * (y1 - y0) * kh, w, pol: rad(pol) });
  const fallback = { tops: band(0.5, 0.82, 2.2, 0.6, 86), bottoms: band(0.3, 0.55, 3.5, 0.5, 85), shoes: band(0, 0.09, 3.6, 0.4, 70), head: focus.hair, acc: focus.body };
  for (const [t, f] of Object.entries(fallback)) if (!focus[t]) focus[t] = f;
  const hairOff = headBone ? focus.hair.c.clone().sub(headBone.getWorldPosition(new THREE.Vector3())) : null;

  // the body tracks play at the version's speed, the blink tracks (morph weights) at real speed
  const mixer = new THREE.AnimationMixer(model);
  const speed = Number(Q.get('speed')) || V.speed || 1;
  const bodyActs = [], faceActs = [];
  // A clip named "<clip>_<hair id>" (e.g. Animation_bob) is the same idle made for that hairstyle (the ear touch rests on
  // the bob instead of going through it). Only one body clip plays at a time: the hairstyle's own, else the plain one.
  const hairIds = ['bun', ...PROF[V.gender].hairs.map((h) => h.id)], hairActs = {};
  let duration = 0;
  for (const clip of gltf.animations) {
    const forHair = hairIds.find((id) => clip.name.endsWith(`_${id}`));
    // (blink tracks of the merged skin zones point at meshes that are gone: dropped; a hairstyle clip blinks the same, so its
    // blink tracks are not played twice)
    const face = forHair ? [] : clip.tracks.filter((t) => t.name.endsWith('.morphTargetInfluences') && model.getObjectByName(t.name.slice(0, -'.morphTargetInfluences'.length)));
    const body = clip.tracks.filter((t) => !t.name.endsWith('.morphTargetInfluences'));
    if (body.length) {
      const a = mixer.clipAction(new THREE.AnimationClip(`${clip.name}_body`, clip.duration, body));
      a.play(); bodyActs.push(a);
      if (forHair) hairActs[forHair] = a;
    }
    if (face.length) { const a = mixer.clipAction(new THREE.AnimationClip(`${clip.name}_face`, clip.duration, face)); a.play(); faceActs.push(a); }
    duration = Math.max(duration, clip.duration);
  }
  const hairVariants = new Set(Object.values(hairActs));
  const clipFor = (hairId) => {
    const own = hairActs[hairId];
    for (const a of bodyActs) a.setEffectiveWeight(own ? (a === own ? 1 : 0) : (hairVariants.has(a) ? 0 : 1));
    info.clip = own ? own.getClip().name.replace(/_body$/, '') : (bodyActs.find((a) => !hairVariants.has(a)) || { getClip: () => ({ name: '' }) }).getClip().name.replace(/_body$/, '');
  };
  clipFor('bun');
  // t = seconds on the page clock; the body is at t * speed in its own loop
  const pose = (t) => {
    for (const a of bodyActs) a.time = (t * speed) % a.getClip().duration;
    for (const a of faceActs) a.time = t % a.getClip().duration;
    mixer.update(0);
  };
  const iL = blinkMesh && blinkMesh.morphTargetDictionary ? blinkMesh.morphTargetDictionary.eyeBlinkLeft : undefined;
  const iR = blinkMesh && blinkMesh.morphTargetDictionary ? blinkMesh.morphTargetDictionary.eyeBlinkRight : undefined;
  const syncBlink = () => {
    if (blinkMesh && iL !== undefined) { blink.L.value = blinkMesh.morphTargetInfluences[iL]; blink.R.value = blinkMesh.morphTargetInfluences[iR ?? iL]; }
    for (const [o, eb] of eyeDarks) eb.value = o.morphTargetInfluences[0];
  };
  info.loaded.push(k);
  // the list in __info.hairs names the hair that is in the boy's own file (his mesh), not the girl's "bun"; the page itself still
  // calls the built-in hair 'bun' inside (the id the cards, the address and the clips use for "the hair of this body file")
  if (V.gender !== 'girl' && hair) PROF[V.gender].hairsLoaded[0] = hair.name;
  if (PROF[V.gender].ownHair === false && hair) hair.visible = false;
  return (loaded[k] = { k, model, meshes, mixer, pose, clipFor, speed, duration: duration || 1, syncBlink, parts, focus, fallback, headBone, headOff, hairOff, headBox, height, pop: 1,
    U, hair, hairs: {}, springs: {}, hairSel: 'bun', zones, skin, worn: {}, loading: {}, base: [...meshes] });
}

// The body's skin zones (one mesh in Blender, one glTF primitive per zone) are drawn as one mesh: an outfit hides a zone
// by leaving its triangles out of the index, so the body stays one draw call instead of ~20. The head zone (it carries the
// blink shapes) and anything that does not fit stay separate meshes and are hidden the plain way.
function mergeSkinZones(zones, meshes) {
  // glTF gives every primitive of a mesh the same morph targets; only zones whose targets move nothing are merged (all but the
  // head). Blender writes float noise (~1e-7) into the normal deltas of the still zones: below 1e-5 counts as nothing.
  const still = (g) => Object.values(g.morphAttributes).every((list) => list.every((a) => a.array.every((v) => Math.abs(v) < 1e-5)));
  const names = Object.keys(zones).filter((n) => zones[n].length === 1 && still(zones[n][0].geometry));
  if (names.length < 2) return null;
  const ms = names.map((n) => zones[n][0]), a = ms[0];
  // GLTFLoader gives every primitive its own Skeleton object over the same bones
  const sameBones = (s) => s.bones.length === a.skeleton.bones.length && s.bones.every((b, i) => b === a.skeleton.bones[i]);
  if (!ms.every((m) => m.isSkinnedMesh && m.geometry.index && sameBones(m.skeleton) && m.parent === a.parent && m.bindMatrix.equals(a.bindMatrix))) return null;
  let geo = null;
  try {
    geo = mergeGeometries(ms.map((m) => { const g = m.geometry.clone(); g.morphAttributes = {}; return g; }), true);
  } catch { geo = null; }
  if (!geo) return null;
  const ranges = {};
  names.forEach((n, i) => { ranges[n] = [geo.groups[i].start, geo.groups[i].count]; });
  geo.clearGroups();
  const full = geo.index.array.slice();
  const mesh = new THREE.SkinnedMesh(geo, a.material);
  mesh.name = 'PODM_Skin_Zones';
  mesh.position.copy(a.position); mesh.quaternion.copy(a.quaternion); mesh.scale.copy(a.scale);
  mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false;
  a.parent.add(mesh);
  mesh.bind(a.skeleton, a.bindMatrix.clone());
  for (const m of ms) { m.removeFromParent(); meshes.splice(meshes.indexOf(m), 1); m.geometry.dispose(); }
  meshes.push(mesh);
  return { mesh, ranges, full, names: new Set(names) };
}
function hideZones(L, hide) {
  for (const [name, ms] of Object.entries(L.zones)) if (!(L.skin && L.skin.names.has(name))) for (const m of ms) m.visible = !hide.has(name);
  if (!L.skin) return;
  const { mesh, ranges, full } = L.skin, idx = mesh.geometry.index;
  let n = 0;
  for (const [name, [s, c]] of Object.entries(ranges)) {
    if (hide.has(name)) continue;
    idx.array.set(full.subarray(s, s + c), n); n += c;
  }
  mesh.geometry.setDrawRange(0, n);
  idx.needsUpdate = true;
  const keep = mesh.userData.podmHands; if (keep && keep.userData.refresh) keep.userData.refresh();   // the hands' second drawing follows what is left of the skin
}

// ---------- hairstyles ----------
// a bone that only the hair file has (e.g. a braid chain): a copy goes under the same parent bone in the character
// (added: the new bones go in this list, so an outfit piece can take its own bones away again)
function adoptBone(L, b, added) {
  const have = L.model.getObjectByName(b.name);
  if (have) return have;
  if (!b.parent || !b.parent.isBone) return null;
  const parent = adoptBone(L, b.parent, added);
  if (!parent) return null;
  const o = new THREE.Bone();
  o.name = b.name; o.position.copy(b.position); o.quaternion.copy(b.quaternion); o.scale.copy(b.scale);
  parent.add(o);
  if (added) added.push(o);
  return o;
}
// bind the skinned hair mesh of a hair file to the character's own bones (by name), so it follows the animation
function attachHair(L, id, gltf, spring) {
  let src = null;
  gltf.scene.traverse((o) => { if (!src && o.isSkinnedMesh && /Hair/i.test(`${o.material.name} ${o.name}`)) src = o; });
  if (!src) throw new Error('no skinned hair mesh in the file');
  const bones = src.skeleton.bones.map((b) => adoptBone(L, b));
  const lost = src.skeleton.bones.filter((b, i) => !bones[i]).map((b) => b.name);
  if (lost.length) throw new Error(`bones not in the character: ${lost.slice(0, 5).join(', ')}`);
  if (spring) L.springs[id] = new SpringHair(L, gltf.scene, spring);
  src.removeFromParent();
  src.bind(new THREE.Skeleton(bones, src.skeleton.boneInverses.map((m) => m.clone())), src.bindMatrix.clone());
  src.castShadow = true; src.receiveShadow = true; src.frustumCulled = false;
  if (src.material.map) limitTexture(src.material.map);
  patchMaterial(src.material, L.U, null);
  src.visible = false;
  L.model.add(src);
  L.meshes.push(src);
  L.hairs[id] = src;
  if (id === 'bun') { if (L.hair) L.hair.visible = false; src.visible = L.hairSel === 'bun'; }   // the HatOn bun copy replaces the body's own bun
  applyHat(L);
}
function setHair(L, id) {
  if (id !== 'bun' && !L.hairs[id]) return;
  const changed = L.hairSel !== id;
  L.hairSel = id;
  if (L.hair) L.hair.visible = id === 'bun' && !L.hairs.bun;   // the HatOn bun copy replaces the body's own bun
  for (const [k, m] of Object.entries(L.hairs)) m.visible = k === id;
  L.clipFor(id);                                                         // the idle made for this hairstyle, if there is one
  fitToHair(L);
  if (changed && L.springs[id]) L.springs[id].reset(90);                 // start from the rest shape, already hanging
}
// A piece that sits on the hair (a headband, a clip) can carry one shape key per hairstyle, named "hair_<id>"
// (hair_bun, hair_bob, hair_braids, hair_ponytail): the shape that sits right on that hairstyle. The shape of the
// hairstyle she wears is on, the others off; a piece without such keys stays as it is.
// HAT (catalog "hat": true on a head piece): while one is worn, the HatOn shape key of every hairstyle is 1 (the hair presses into a groove
// under the band), 0 when it is off, also after a hairstyle switch or a late hair load; a hair file without the key is left as it is.
// The band is also a set of spring-bone colliders (spheres round the band, made from the lowest 3 cm of the piece in the rest pose), so
// ponytail, braids and tendrils hang over the band, not through it.
const HAT_MORPH = 'HatOn', HAT_BAND_H = 0.03, HAT_REACH = Number(Q.get('hatr') ?? 0.022), HAT_BINS = 16;
function applyHat(L) {
  const on = !!(L.worn && L.worn.head && L.worn.head.item.hat), list = [...Object.values(L.hairs || {})];
  if (L.hair) L.hair.traverse((o) => { if (o.isMesh) list.push(o); });
  for (const m of list) {
    const i = m.morphTargetDictionary && m.morphTargetDictionary[HAT_MORPH];
    if (i !== undefined && m.morphTargetInfluences) m.morphTargetInfluences[i] = on ? 1 : 0;
  }
  info.hat = on;
}
// the band ring of a hat piece: points in the rest pose (world), then [bone-local offset] per bin round the band
function hatRing(src, headName) {
  const pts = [], v = new THREE.Vector3(); let hb = null;
  for (const m of src) {
    const pos = m.geometry.attributes.position, idx = m.skeleton.bones.findIndex((b) => b.name === headName);
    if (idx < 0) continue;
    hb = hb || { inv: m.skeleton.boneInverses[idx].clone() };
    for (let i = 0; i < pos.count; i++) pts.push(v.fromBufferAttribute(pos, i).applyMatrix4(m.bindMatrix).clone());
  }
  if (!hb || !pts.length) return [];
  let y0 = Infinity; for (const p of pts) if (p.y < y0) y0 = p.y;
  const S = pts.filter((p) => p.y < y0 + HAT_BAND_H);
  let zb = Infinity; for (const p of S) zb = Math.min(zb, p.z);
  let x0 = Infinity, x1 = -Infinity;                                    // the head width from the rear 13 cm only (the brim sticks out in front)
  for (const p of S) if (p.z < zb + 0.13) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); }
  const cx = (x0 + x1) / 2, rx = (x1 - x0) / 2, zc = zb + rx * 1.1, ym = y0 + HAT_BAND_H / 2;
  // per angle bin round the head axis: the band's own lower edge (the lowest point in 0.6-1.35 x the half width), so a band that tilts
  // (front up) is followed at its real height; the brim tip (far out) is left out. Radius = the widest point within 3 cm above that edge.
  const bin = (p) => { const a = Math.atan2(p.x - cx, p.z - zc); return ((Math.round(a / (TAU / HAT_BINS)) % HAT_BINS) + HAT_BINS) % HAT_BINS; };
  const B = new Array(HAT_BINS).fill(null);
  for (const p of pts) { const r = Math.hypot(p.x - cx, p.z - zc); if (r < rx * 0.6 || r > rx * 1.35) continue; const b = bin(p); if (!B[b] || p.y < B[b].y0) B[b] = { y0: p.y, r: 0 }; }
  for (const p of pts) { const b = bin(p); if (B[b] && p.y < B[b].y0 + HAT_BAND_H) B[b].r = Math.max(B[b].r, Math.min(Math.hypot(p.x - cx, p.z - zc), rx * 1.35)); }
  const out = [];
  B.forEach((e, b) => { if (!e || e.r < rx * 0.6) return; const a = b * TAU / HAT_BINS; out.push(new THREE.Vector3(cx + e.r * Math.sin(a), e.y0 + HAT_BAND_H / 2, zc + e.r * Math.cos(a)).applyMatrix4(hb.inv)); });
  return out;
}
// A hairstyle can move the hat (catalog hair "hatOffset"): a change in the rest-pose local space of the bone CC_Base_Head (metres),
// new point = M x old point. Either { "matrix": [16 numbers, column-major] } or { "position": [x,y,z], "quaternion": [x,y,z,w],
// "scale": [x,y,z] } (each optional). A hairstyle without it leaves the hat as its file has it. The hat file itself is not changed.
function hatMatrix(o) {
  const M = new THREE.Matrix4(), nums = (a, n) => Array.isArray(a) && a.length === n && a.every(Number.isFinite);
  if (!o) return M;
  if (nums(o.matrix, 16)) return M.fromArray(o.matrix);
  return M.compose(new THREE.Vector3(...(nums(o.position, 3) ? o.position : [0, 0, 0])),
    new THREE.Quaternion(...(nums(o.quaternion, 4) ? o.quaternion : [0, 0, 0, 1])).normalize(),
    new THREE.Vector3(...(nums(o.scale, 3) ? o.scale : [1, 1, 1])));
}
function hatColliders(L) {
  const hat = L.worn.head && L.worn.head.item.hat ? L.worn.head : null;
  const hair = profOf(L).hairs.find((h) => h.id === L.hairSel), M = hatMatrix(hair && hair.hatOffset);
  if (hat) for (const m of hat.meshes) {                                 // moved through the bind matrices, always from the file's own ones
    const i = m.skeleton.bones.findIndex((b) => b.name === 'CC_Base_Head');
    if (i < 0) continue;
    const inv = m.skeleton.boneInverses, base = m.userData.hatBase || (m.userData.hatBase = inv.map((x) => x.clone()));
    const T = base[i].clone().invert().multiply(M).multiply(base[i]);
    inv.forEach((x, j) => x.multiplyMatrices(base[j], T));
  }
  info.hatOffset = hat && hair && hair.hatOffset ? hair.id : null;
  L.hatCols = hat && hat.hatRing ? hat.hatRing.map((off) => ({ bone: L.model.getObjectByName('CC_Base_Head'), off: off.clone().applyMatrix4(M), w: new THREE.Vector3(), reach: HAT_REACH })).filter((c) => c.bone) : [];
  info.hatColliders = L.hatCols.length;
}
function fitToHair(L) {
  applyHat(L); hatColliders(L);
  for (const p of Object.values(L.worn)) for (const m of p.meshes) {
    const d = m.morphTargetDictionary;
    if (!d || !m.morphTargetInfluences) continue;
    for (const [name, i] of Object.entries(d)) if (name.startsWith('hair_')) m.morphTargetInfluences[i] = name === `hair_${L.hairSel === 'tripo_bun' ? 'bun' : L.hairSel}` ? 1 : 0;
  }
}

// spring hair (VRM-style spring bones): every bone of a chain has a tail point that keeps its speed (minus drag),
// is pulled toward the bone's rest direction (stiffness) and down (gravity), stays at the bone's length, and is pushed
// out of the collider spheres. The bone then turns to point at its tail. Fixed 60 Hz steps, so it runs the same at any frame rate.
const SPRING_STEP = 1 / 60, _sh = new THREE.Vector3(), _st = new THREE.Vector3(), _sd = new THREE.Vector3(), _sq = new THREE.Quaternion(),
  _sq2 = new THREE.Quaternion(), _sm = new THREE.Matrix4(), DOWN = new THREE.Vector3(0, -1, 0);
class SpringHair {
  constructor(L, rest, cfg) {
    this.L = L; this.cfg = cfg; this.acc = 0;
    rest.updateMatrixWorld(true);                                        // the hair file stands in the rest pose
    this.cols = cfg.colliders.map(([bone, x, y, z, reach]) => {
      const name = `CC_Base_${bone}`, rb = rest.getObjectByName(name);
      return { bone: L.model.getObjectByName(name), off: new THREE.Vector3(x, y, z).applyMatrix4(_sm.copy(rb.matrixWorld).invert()), w: new THREE.Vector3(), reach: reach || 0 };
    });
    this.chains = cfg.chains.map((prefix) => {
      const bones = [];
      L.model.traverse((o) => { if (o.isBone && o.name.startsWith(prefix)) bones.push(o); });
      bones.sort((a, b) => a.name.localeCompare(b.name));
      return bones.map((b, i) => {
        const tail = (bones[i + 1] || b).position.clone();             // last bone: same length and direction as the one before
        return { b, q0: b.quaternion.clone(), tail, axis: tail.clone().normalize(), cur: new THREE.Vector3(), prev: new THREE.Vector3() };
      });
    });
  }
  reset(settle = 0) {
    for (const ch of this.chains) for (const j of ch) j.b.quaternion.copy(j.q0);
    this.L.model.updateMatrixWorld(true);
    for (const ch of this.chains) for (const j of ch) { j.cur.copy(j.tail).applyMatrix4(j.b.matrixWorld); j.prev.copy(j.cur); }
    for (let i = 0; i < settle; i++) this.step(SPRING_STEP);
  }
  update(dt, worldDone = false) {                                        // after the animation pose, before the draw
    if (!worldDone) this.L.model.updateMatrixWorld(true);
    this.acc = Math.min(this.acc + dt, SPRING_STEP * 6);
    while (this.acc >= SPRING_STEP) { this.step(SPRING_STEP); this.acc -= SPRING_STEP; }
  }
  step(dt) {
    const { stiffness, drag, gravity, hit, r } = this.cfg, R = r + hit;
    const hc = this.L.hatCols || [];
    for (const c of this.cols) c.w.copy(c.off).applyMatrix4(c.bone.matrixWorld);
    for (const c of hc) c.w.copy(c.off).applyMatrix4(c.bone.matrixWorld);
    for (const ch of this.chains) for (const j of ch) {
      const b = j.b, head = _sh.setFromMatrixPosition(b.matrixWorld);
      b.parent.getWorldQuaternion(_sq).multiply(j.q0);                   // the bone's rest turn in the world
      const len = _st.copy(j.tail).applyMatrix4(b.matrixWorld).distanceTo(head);
      const next = _st.copy(j.cur).sub(j.prev).multiplyScalar(1 - drag).add(j.cur)
        .addScaledVector(_sd.copy(j.axis).applyQuaternion(_sq), stiffness * dt).addScaledVector(DOWN, gravity * dt);
      next.sub(head).setLength(len).add(head);
      for (let ci = 0; ci < 2; ci++) for (const c of ci ? hc : this.cols) {
        const d = _sd.copy(next).sub(c.w), l = d.length();
        const Rc = c.reach || R;
        if (l < Rc) { next.copy(c.w).addScaledVector(d, Rc / Math.max(l, 1e-6)); next.sub(head).setLength(len).add(head); }
      }
      j.prev.copy(j.cur); j.cur.copy(next);
      const to = _sd.copy(next).sub(head).applyQuaternion(_sq.invert()).normalize();
      const maxA = this.cfg.maxAngle;
      if (maxA && j.axis.dot(to) < Math.cos(maxA)) {                       // never more than maxA from the rest direction: no stretched spikes in a fast fling
        const ax = new THREE.Vector3().crossVectors(j.axis, to);
        if (ax.lengthSq() < 1e-12) ax.set(1, 0, 0).cross(j.axis); ax.normalize();
        to.copy(j.axis).applyAxisAngle(ax, maxA);
        next.copy(to).applyQuaternion(_sq.clone().invert()).multiplyScalar(len).add(head);   // the tail point stays on the clamped direction
        j.cur.copy(next);
      }
      b.quaternion.copy(j.q0).multiply(_sq2.setFromUnitVectors(j.axis, to));
      b.updateMatrixWorld(true);
    }
  }
}
async function loadHairs(L, only = null, bg = false) {
  const P = profOf(L);
  for (const h of P.hairs) {
    if (!h.glb || L.hairs[h.id] || (only && h.id !== only)) continue;
    const late = bg && h.id !== L.hairSel;                              // the style on stage first; the others after the first picture, low priority
    try {
      if (late) await bgReady(1500); else if (bg && !SHOT) await readyP;      // (the style on stage: right after the first picture, so its decoding does not delay the first frames)
      attachHair(L, h.id, await loadGlb(h.glb, null, late), h.spring);
      P.hairsLoaded.push(h.id);
      if (P.colorList) await applyColor(L, 'hair');                     // in the chosen colour before its card picture is taken
      queueHairThumb(L, h.id);
      if (P.wantHair === h.id || (only === h.id && !P.wantHair)) { setHair(L, h.id); P.wantHair = null; }
    } catch (err) { info.hairMissing.push(`${h.id}: ${(err && err.message) || err}`); }
    renderGrid();
  }
}

// ---------- hair and eye colours ----------
const colorTex = new Map(), colorTexDone = new Map();                    // picture path -> Promise<Texture> / Texture (only the shown ones stay)
const colorRun = { hair: 0, eye: 0 };
const fileOf = (p) => p.split('?')[0].split('/').pop();
// every material that some colour of this kind changes, with the file and the material key of the list
function colorTargets(L, kind) {
  const mats = new Map(), P = profOf(L);
  for (const c of P.colorList[kind] || []) for (const [file, keys] of Object.entries(c.maps || {})) {
    const h = P.hairs.find((x) => x.glb && fileOf(x.glb) === file);
    const meshes = file === fileOf(VERS[L.k].glb) ? L.base : h && L.hairs[h.id] ? [L.hairs[h.id]] : [];
    for (const key of Object.keys(keys)) for (const o of meshes) for (const m of [].concat(o.material)) {
      if (key.endsWith('*') ? m.name.startsWith(key.slice(0, -1)) : m.name === key) mats.set(m, { file, key });
    }
  }
  return mats;
}
// a colour picture with the same settings as the model's own (sRGB, flipY off, wrap, filters, uv channel)
function loadColorTex(path, like) {
  if (!colorTex.has(path)) {
    colorTex.set(path, new THREE.ImageLoader().loadAsync(path).then((img) => {
      const t = like ? like.clone() : Object.assign(new THREE.Texture(), { flipY: false, colorSpace: THREE.SRGBColorSpace });
      t.source = new (THREE.TextureSource || THREE.Source)(img); t.name = path; t.needsUpdate = true;   // own source: the clone shared the model's
      limitTexture(t);
      colorTexDone.set(path, t);
      return t;
    }).catch((err) => { colorTex.delete(path); throw err; }));
  }
  return colorTex.get(path);
}
// A hairstyle can start in its own colour (catalog hair "defaultColor": <colour id>; "swatches": { <colour id>: {mid, light, shadow} }
// changes how that button looks for this style only). It counts until the user picks a colour; then the pick goes for every style.
const hairColourOf = (P, hair) => (!P.hairPicked && hair && hair.defaultColor) || P.look.hair;
// put the chosen colour (look[kind]) on every material of this kind; GPU copies that nothing shows any more are freed
async function applyColor(L, kind, newThumbs = false) {
  const P = L && profOf(L);
  if (!P || !P.colorList || !P.look[kind]) return;
  const run = ++colorRun[kind];
  const c = P.colorList[kind].find((x) => x.id === P.look[kind]);
  const targets = colorTargets(L, kind), want = [];
  for (const [m, { file, key }] of targets) {
    if (!('podmMap' in m.userData)) m.userData.podmMap = m.map;           // the model's own picture = the default colour
    const own = kind === 'hair' && P.hairs.find((x) => x.glb && fileOf(x.glb) === file);        // this style's own start colour, if it has one
    const cc = own ? P.colorList[kind].find((x) => x.id === hairColourOf(P, own)) || c : c;
    const p = cc && cc.maps && cc.maps[file] && cc.maps[file][key];
    want.push([m, p ? loadColorTex(p, m.userData.podmMap) : Promise.resolve(m.userData.podmMap)]);
  }
  colorLoading[kind] = true;
  let tex;
  try { tex = await Promise.all(want.map((w) => w[1])); } catch (err) {
    info.errors.push(`colour ${P.look[kind]}: ${(err && err.message) || err}`);
    if (run === colorRun[kind]) colorLoading[kind] = false;
    return;
  }
  if (run !== colorRun[kind]) return;                                    // a newer pick came in meanwhile
  colorLoading[kind] = false;
  let changed = false;
  want.forEach(([m], i) => { if (m.map !== tex[i]) { m.map = tex[i]; changed = true; } });
  const inUse = new Set();
  for (const k of ['hair', 'eye']) for (const [m] of colorTargets(L, k)) if (m.map) inUse.add(m.map);
  for (const [m] of targets) { const o = m.userData.podmMap; if (o && !inUse.has(o)) o.dispose(); }   // uploaded again if picked again
  const mine = new Set((P.colorList[kind] || []).flatMap((x) => Object.values(x.maps || {}).flatMap((ks) => Object.values(ks))));
  for (const [p, t] of [...colorTexDone]) if (mine.has(p) && !inUse.has(t)) { t.dispose(); colorTexDone.delete(p); colorTex.delete(p); }
  if (changed && newThumbs) {                                            // the hair and body cards show the new colour
    for (const h of P.hairs) if (h.id === 'bun' || L.hairs[h.id]) queueHairThumb(L, h.id);
    queueThumbs(L, false);
  }
}
function pickColor(kind, id) {
  const P = PROF[VERS[current].gender], L = loaded[current], worn = L && P.hairs.find((h) => h.id === L.hairSel);
  if (!colorList || (kind === 'hair' ? hairColourOf(P, worn) : look[kind]) === id || !(colorList[kind] || []).some((c) => c.id === id)) return;
  look[kind] = id;
  if (kind === 'hair') P.hairPicked = true;
  syncLookUrl();
  renderGrid();
  applyColor(loaded[current], kind, true).then(renderGrid);
}
// the address keeps the colours that are not the default (of the character on stage)
function syncLookUrl() {
  const u = new URL(location.href);
  for (const kind of ['hair', 'eye']) {
    const d = colorList && ((colorList[kind] || []).find((c) => c.default) || {}).id;
    const P = PROF[VERS[current].gender], keep = kind === 'hair' && P.hairPicked && P.hairs.some((h) => h.defaultColor);   // a pick of the default colour must survive a reload
    if (!look[kind] || (look[kind] === d && !keep)) u.searchParams.delete(`${kind}Color`); else u.searchParams.set(`${kind}Color`, look[kind]);
  }
  history.replaceState(null, '', u);
}

// ---------- outfit pieces ----------
const itemOf = (key) => catalog && catalog.items.find((it) => it.key === key);
// card caption: the set the piece belongs to ("classic-navy-female-top" -> "Classic Navy", "podm-basic-top" -> "PODM Basic")
const setName = (it) => it.set || (it.key.includes('-female-') ? it.key.split('-female-')[0] : it.key.split('-').slice(0, -1).join('-'))
  .split('-').map((w) => (w === 'podm' ? 'PODM' : w[0].toUpperCase() + w.slice(1))).join(' ');
function disposeObject(root) {
  root.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    for (const m of o.material ? [].concat(o.material) : []) {
      for (const v of Object.values(m)) if (v && v.isTexture) v.dispose();
      m.dispose();
    }
  });
}
// bind a piece file's skinned meshes to the character's bones (by name); spring chains get their own swing
function attachPiece(L, it, gltf) {
  const src = [];
  gltf.scene.traverse((o) => { if (o.isSkinnedMesh) src.push(o); });
  if (!src.length) throw new Error('no skinned mesh in the file');
  const added = [], binds = [];
  let mask = null;
  gltf.scene.updateMatrixWorld(true);
  const ring = it.hat ? hatRing(src, 'CC_Base_Head') : null;
  for (const m of src) {
    const bones = m.skeleton.bones.map((b) => adoptBone(L, b, added));
    const lost = m.skeleton.bones.filter((b, i) => !bones[i]).map((b) => b.name);
    if (lost.length) { for (const b of added.reverse()) b.removeFromParent(); throw new Error(`bones not in the character: ${lost.slice(0, 5).join(', ')}`); }
    binds.push(bones);
  }
  const spring = it.spring ? new SpringHair(L, gltf.scene, { stiffness: 0.9, drag: 0.3, gravity: 0.45, hit: 0.02, r: 0.03, colliders: [], ...it.spring }) : null;
  const box = new THREE.Box3();
  src.forEach((m, i) => {
    m.removeFromParent();
    m.bind(new THREE.Skeleton(binds[i], m.skeleton.boneInverses.map((x) => x.clone())), m.bindMatrix.clone());
    m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
    for (const mat of [].concat(m.material)) {
      for (const v of Object.values(mat)) if (v && v.isTexture) { limitTexture(v); if (!(v === mat.map && (it.texFilter || DBG_TEXF))) srgbMips(v); }
      if (mat.map && (it.texFilter || DBG_TEXF)) texFilter(mat.map, DBG_TEXF || it.texFilter);
      patchMaterial(mat, L.U, null, VERS[L.k].gender !== 'girl' || GIRL_TONE);   // the cloth tone fix: the boy; the girl too (QC2A-02), ?gtone=0 switches it off for her
    }
    if (it.slot === 'bottom' || it.slot === 'outer') prepareMask([m]);
    if (it.tuckPush) preparePush([m], it.tuckPush);
    if (it.tuckOver || it.keepOver) prepareOver([m], it.tuckOver || []);
    L.model.add(m); L.meshes.push(m);
    m.updateMatrixWorld(true);
    box.union(geoBox(m));                                                // the bind (rest) pose: steady framing for the tab
  });
  if (spring) spring.reset(90);
  if (it.slot === 'top') mask = prepareCover(src);                       // the inner layer: what a jacket covers is not drawn
  if (it.slot === 'top') markInner(src);
  if (it.slot === 'bottom') markBottom(src, it);
  const shoeU = it.slot === 'shoes' && VERS[L.k].gender === 'boy' ? prepareShoe(src) : null;   // boy shoes: the hem table of a long trouser (shoe tuck)
  const above = (it.slot === 'top' || it.slot === 'outer') && (it.overBottom || it.overBottomFor) ? prepareAbove(src, it.overBottom || 0) : null;
  const front = it.slot === 'outer' ? prepareFront(src) : null;
  return { key: it.key, item: it, meshes: src, spring, box, added, mask, front, above, shoeU, hatRing: ring };
}
function takeOff(L, p) {
  for (const c of Object.values(p.covers || {})) c.tex.dispose();
  if (p.shoeHem) p.shoeHem.dispose();
  for (const m of p.meshes) {
    m.removeFromParent(); const i = L.meshes.indexOf(m); if (i >= 0) L.meshes.splice(i, 1);
    disposeObject(m); m.skeleton.dispose();                              // the skeleton's bone texture too
    if (m.customDepthMaterial) m.customDepthMaterial.dispose();
  }
  for (const b of p.added.reverse()) b.removeFromParent();
  if (L.worn[p.item.slot] === p) delete L.worn[p.item.slot];
}
// skin zones under the worn pieces are hidden; the tab cameras frame the worn pieces
function outfitChanged(L) {
  applyHat(L); hatColliders(L);
  // Neck accessories can carry a fitted shape named top_<catalog key> for each collar.
  // An unlisted top (or no top) uses the exported base shape.
  const necklace = L.worn['acc:neck'];
  if (necklace) {
    const fit = L.worn.top ? 'top_' + L.worn.top.key : null;
    for (const mesh of necklace.meshes) {
      for (const [name, index] of Object.entries(mesh.morphTargetDictionary || {})) {
        if (name.startsWith('top_')) mesh.morphTargetInfluences[index] = Number(name === fit);
      }
    }
  }
  hideZones(L, new Set(Object.values(L.worn).flatMap((p) => p.item.hide || [])));
  // layers (tuck.js): the inner top is not drawn where the outer top covers it, and the bottom is not drawn above the
  // hem of the layers over it (the lowest covering one decides); nothing worn above, nothing clipped
  const { top, outer, bottom } = L.worn, body = L.skin && L.skin.mesh;
  if (top) { tuckInner(top, outer || null, body); setOver(top, !outer); }
  if (outer) for (const copy of outer.front) copy.visible = !!top;        // the outer wins where the inner comes through
  // a tight top reads over the bottom; a top or jacket with "overBottomFor" ({ bottom key: m }) does so only over those bottoms
  // (a high raw waistband and its bow); "overBottomBare": a jacket only while no inner top is worn
  for (const p of [top, outer]) if (p && p.above) {
    const by = !bottom ? null : p.item.overBottomFor && p.item.overBottomFor[bottom.key] !== undefined ? p.item.overBottomFor[bottom.key] : p.item.overBottom;
    const on = by !== undefined && by !== null && !(p.item.overBottomBare && top) && !(bottom && (bottom.item.noTuckUnder || []).includes(p.key));
    for (const copy of p.above) { copy.visible = on; if (on) copy.userData.above.value = by; }
  }
  // boy shoes under a long trouser with "shoeTuck": the shoe is not drawn above the trouser's hem line (tuck.js, ?tuck=0 off)
  if (L.worn.shoes) tuckShoes(L.worn.shoes, bottom && bottom.item.shoeTuck && !bottom.item.hidden && !L.worn.shoes.item.noShoeTuck ? bottom : null, [L.skin && L.skin.mesh, ...Object.values(L.zones).flat()].filter(Boolean));
  if (outer) tuckCrop(outer, !!top);                                     // a real inner top replaces the jacket's own crop
  if (bottom) liftKept(bottom, bottom.item.keepOver && top && !outer && top.item.tuckOver ? Math.max(...top.item.tuckOver.map((z) => z.by)) + 0.006 : 0);
  if (bottom && !bottom.item.hidden) tuckBottom(bottom, [top, outer].filter((p) => p && p.item.tuck !== false && !(bottom.item.noTuckUnder || []).includes(p.key)).map((p) => p.hem || (p.hem = hemOf(p.meshes, body, p.item))), [top, outer].flatMap((p) => (p && p.item.tuckSpare) || []), [top, outer].some((p) => p && (bottom.item.noTuckUnderFront || []).includes(p.key)));
  // bottom "noTuckUnder": [top keys] = the bottom is drawn whole over those tops (the top tucked into it); "noTuckUnderFront": the same for the front half only, the back keeps the tuck (GSB-01 Pearl shorts)
  // hidden under-layer (safety shorts): coloured "underTint" of the dress (Roselight: blush) or of the skirt (sampled from its texture) over it, else its own colour (charcoal)
  { for (const p of Object.values(L.worn)) if (p.item.hidden) for (const m of p.meshes) for (const mat of [].concat(m.material)) {
      const uc = p.item.slot === 'acc:under' ? (bottom && (bottom.item.underTint || bottom.item.underColor)) || null : (top && top.item.dress && (top.item.underTint || top.item.underColor)) || null;   // a skirt tints its own under-layer, a dress the shorts it wears as its bottom
      if (!mat.userData.col0) mat.userData.col0 = mat.color.clone();
      if (uc) mat.color.set(uc); else mat.color.copy(mat.userData.col0);
    } }
  for (const [t, has] of Object.entries(TAB_SLOTS)) {
    const box = new THREE.Box3();
    for (const p of Object.values(L.worn)) if (has(p.item.slot) && !p.item.hidden) box.union(p.box);
    if (box.isEmpty()) { L.focus[t] = L.fallback[t]; continue; }
    const c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3());
    const [kh, pol] = { tops: [2.2, 86], bottoms: [3.5, 85], shoes: [3.6, 70], head: [2.2, 86], acc: [1.6, 85] }[t];
    L.focus[t] = { c, h: Math.max(s.y * kh, 0.35), w: Math.max(s.x * 1.9, 0.3), pol: rad(pol) };
  }
  if (whole) wholeFrame(L);
  info.outfit = Object.values(L.worn).map((p) => p.key).sort();
  L.floorY = floorUnder(L);
}
// The floor (and the soft shadow under her) goes where the soles really are: the lowest point of the worn shoes, or of the
// bare feet, over the whole idle loop. The scene file's floor height was 3-4 cm above the soles, so the shoes sank into it.
const _sole = new THREE.Vector3();
function floorUnder(L) {
  const ms = (L.worn.shoes ? L.worn.shoes.meshes : [L.skin && L.skin.mesh, ...(L.zones.Skin_Foot || [])]).filter((m) => m && m.isSkinnedMesh && m.parent);
  if (!ms.length || !L.duration) return FLOOR_Y;
  const pick = ms.map((m) => {                                          // the lowest 5 cm of each mesh in its rest shape: the soles
    const pos = m.geometry.attributes.position, ids = [];
    m.geometry.computeBoundingBox();
    const lim = m.geometry.boundingBox.min.y + 0.05;
    for (let i = 0; i < pos.count; i++) if (pos.getY(i) < lim) ids.push(i);
    return [m, pos, ids];
  });
  let min = Infinity;
  const n = 16, loop = L.duration / L.speed;
  for (let s = 0; s < n; s++) {
    L.pose((s / n) * loop); L.model.updateMatrixWorld(true);           // the render loop poses her again before the next frame
    for (const [m, pos, ids] of pick) for (const i of ids) {
      m.applyBoneTransform(i, _sole.fromBufferAttribute(pos, i)).applyMatrix4(m.matrixWorld);
      if (_sole.y < min) min = _sole.y;
    }
  }
  return Number.isFinite(min) ? min : FLOOR_Y;
}
// shoe tuck (tuck.js): with a long trouser that has "shoeTuck", the hem line follows the posed trouser every frame
function shoeFollow(L) {
  const { bottom, shoes } = L.worn;
  if (!bottom || !shoes || !shoes.shoeU || !shoes.shoeU.uShoeOn.value || tuckOn.value < 0.5) return;
  L.model.updateMatrixWorld(true);
  followShoes(shoes, bottom);
}
// put a piece on (loads its file); the piece in the same slot comes off once the new one is in
async function wear(L, key) {
  const it = itemOf(key);
  if (!it) { info.outfitErrors.push(`${key}: not in the catalog`); return; }
  if (L.worn[it.slot] && L.worn[it.slot].key === key) return;
  L.loading[it.slot] = key; renderGrid();
  let gltf;
  try { gltf = await gltfLoader.loadAsync(it.glb); } catch (err) {
    info.outfitErrors.push(`${key}: ${(err && err.message) || err}`);
    if (L.loading[it.slot] === key) delete L.loading[it.slot];
    renderGrid(); return;
  }
  if (L.loading[it.slot] !== key) { disposeObject(gltf.scene); return; } // another pick for this slot came in meanwhile
  if (it.slot === 'acc:under' && !(L.worn.bottom && L.worn.bottom.item.under === key)) { delete L.loading[it.slot]; disposeObject(gltf.scene); return; }   // the skirt went before its under-layer loaded
  delete L.loading[it.slot];
  let p;
  try { p = attachPiece(L, it, gltf); } catch (err) { info.outfitErrors.push(`${key}: ${err.message}`); disposeObject(gltf.scene); renderGrid(); return; }
  const prev = L.worn[it.slot];
  if (prev) takeOff(L, prev);
  L.worn[it.slot] = p;
  // DRESS (catalog "dress": true on a top, e.g. Roselight): no bottom under it. The bottom worn before comes back when the dress goes.
  // "under": "<key>" on the dress = a hidden bottom item (safety shorts) is worn under it instead of nothing. A bottom picked while a dress
  // is on takes the dress's place by the default top (the picked bottom stays).
  if (it.slot === 'top' && it.dress) {
    if (!(prev && prev.item.dress) && L.worn.bottom && !L.worn.bottom.item.hidden) L.bottomBeforeDress = L.worn.bottom.key;
    const u = it.under && itemOf(it.under);
    if (L.worn['acc:under']) takeOff(L, L.worn['acc:under']);
    if (u) wear(L, u.key); else if (L.worn.bottom) takeOff(L, L.worn.bottom);
  } else if (it.slot === 'top' && prev && prev.item.dress) {
    const b = L.bottomBeforeDress || (catalog.default && catalog.default.bottom); L.bottomBeforeDress = null;
    if (b && itemOf(b)) wear(L, b);
  } else if (it.slot === 'bottom' && !it.hidden && L.worn.top && L.worn.top.item.dress) {
    const d = catalog.default && catalog.default.top;
    L.bottomBeforeDress = key;
    if (d && d !== L.worn.top.key && itemOf(d)) wear(L, d);
  }
  // a skirt with "under": "<key of a hidden acc:under item>" wears that item (safety shorts) as a second bottom layer; any other bottom drops it
  if (it.slot === 'bottom' && !it.hidden) {
    const u = it.under && itemOf(it.under);
    if (u && u.slot === 'acc:under') wear(L, u.key); else if (L.worn['acc:under']) { takeOff(L, L.worn['acc:under']); outfitChanged(L); }
  }
  // every piece mixes with every other (cards, not fixed outfits); a pair that cannot be worn together is listed in either
  // piece's conflicts: an extra comes off, a top / bottom / shoes goes back to the default piece of its slot
  const clash = Object.values(L.worn).filter((q) => q !== p && ((it.conflicts || []).includes(q.key) || (q.item.conflicts || []).includes(key)));
  for (const q of clash) {
    const d = catalog && catalog.default && catalog.default[q.item.slot];
    if (['top', 'bottom', 'shoes'].includes(q.item.slot) && d && d !== q.key && !(it.conflicts || []).includes(d)) wear(L, d);
    else takeOff(L, q);
  }
  fitToHair(L);
  outfitChanged(L);
  if (L === loaded[current]) syncOutfitUrl(L);
  renderGrid();
}
function takeOffSlot(L, slot) {
  // she is never left without a top: the inner top only comes off under a jacket (the jacket's own crop returns), and a
  // jacket with no inner top chosen gives way to the top worn before it (else the default) before it goes
  if (slot === 'top' && L.worn.top && !L.worn.outer) return;
  if (slot === 'outer' && L.worn.outer && !L.worn.top) {
    const d = L.beforeJacket && itemOf(L.beforeJacket) ? L.beforeJacket : catalog && catalog.default && catalog.default.top;
    if (d) { wear(L, d).then(() => { if (L.worn.top) takeOffSlot(L, 'outer'); }); return; }
  }
  delete L.loading[slot];
  if (L.worn[slot]) takeOff(L, L.worn[slot]);
  outfitChanged(L); syncOutfitUrl(L); renderGrid();
}
// the address keeps every piece that is not the default, so a link shows the same look
function syncOutfitUrl(L) {
  if (!catalog) return;
  const u = new URL(location.href), d = catalog.default || {};
  for (const s of ['top', 'outer', 'bottom', 'shoes', 'head']) {
    const w = L.worn[s] && L.worn[s].key;
    // under a jacket the default top is written too: without ?top= the jacket's own crop is worn
    if (w && (w !== d[s] || (s === 'top' && L.worn.outer))) u.searchParams.set(s, w); else u.searchParams.delete(s);
  }
  const acc = Object.values(L.worn).filter((p) => p.item.slot.startsWith('acc:') && !p.item.hidden).map((p) => p.key);
  if (acc.length) u.searchParams.set('acc', acc.join(',')); else u.searchParams.delete('acc');
  history.replaceState(null, '', u);
}
// the look to start with: the catalog default, then the address (?top= &bottom= &shoes= &head= &acc=a,b)
function startLook(fromAddress = true) {                                 // fromAddress: only for the character that the page started with
  const d = { ...(catalog.default || {}) };
  // the piece goes to its own slot, so an old address with a jacket as ?top= still dresses it over the default top
  const picked = new Set();
  const A = fromAddress ? Q : new URLSearchParams();
  for (const s of ['top', 'outer', 'bottom', 'shoes', 'head']) { const it = A.get(s) && itemOf(A.get(s)); if (it) { d[it.slot] = it.key; picked.add(it.slot); } }
  { const tp = d.top && itemOf(d.top);                                  // a dress: no default bottom under it (the hidden safety shorts, when it has them)
    if (tp && tp.dress && !picked.has('bottom')) { const u = tp.under && itemOf(tp.under); if (u) d.bottom = u.key; else delete d.bottom; } }
  // a jacket with no inner chosen, or with one that cannot go under it, wears its own
  if (picked.has('outer') && (!picked.has('top') || !itemOf(d.top).underOuter)) delete d.top;
  const keys = Object.values(d);
  for (const k of (A.get('acc') || '').split(',')) if (k && itemOf(k)) keys.push(k);
  return keys;
}

// ---------- camera: frames the piece of the active tab in the free area above the sheet; drag turns, pinch / wheel goes to the face ----------
const FOV = 26;
const camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 60);
const view = { az: rad(Number(Q.get('az') || 0)), pol: rad(85), c: new THREE.Vector3(0, 0.75, 0), h: 1.7, w: 0.8, zoom: 0 };
const goal = { az: view.az, tilt: 0, zoom: 0 };
// QC tooling (debug only): ?debug&el=<degrees> = camera elevation (0 = level, + from above, - from below, -85..85); without it nothing changes
const EL_DEBUG = Q.has('debug') && Q.has('el') && Number.isFinite(Number(Q.get('el'))) ? Math.max(-85, Math.min(85, Number(Q.get('el')))) : null;
let W = 1, H = 1, tab = 'body', whole = false;
// locked camera (user, 5 Dec): always the whole-body front frame; drag only turns her left/right (360°), and she springs
// back to the front as soon as the finger lets go. No zoom, no tilt, tabs don't move the camera. ?shot / ?free = the old free camera.
const LOCK = !SHOT && !Q.has('free');
function resize() {
  W = app.clientWidth; H = app.clientHeight;
  renderer.setSize(W, H, false);
}
new ResizeObserver(resize).observe(app);
resize();

const _c = new THREE.Vector3(), _f = new THREE.Vector3();
function updateCamera(dt, snap) {
  const L = loaded[current];
  if (!L) return;
  const P = LOCK ? (L.focus.whole || L.focus.body) : whole ? (L.focus.whole || L.focus.body) : (L.focus[tab] || L.focus.body), F = L.focus.face;
  if (L.headBone && L.headOff) F.c.copy(L.headBone.getWorldPosition(_f)).add(L.headOff);   // the face view follows the head
  if (L.headBone && L.hairOff) L.focus.hair.c.copy(L.headBone.getWorldPosition(_f)).add(L.hairOff);   // so does the hair view
  const k = snap ? 1 : 1 - Math.exp(-dt * 7);
  view.zoom += (goal.zoom - view.zoom) * k;
  const z = view.zoom * view.zoom * (3 - 2 * view.zoom);
  view.az += (goal.az - view.az) * (snap ? 1 : 1 - Math.exp(-dt * 14));
  view.pol += ((EL_DEBUG === null ? THREE.MathUtils.lerp(P.pol, F.pol, z) + goal.tilt : rad(90 - EL_DEBUG)) - view.pol) * k;
  _c.copy(P.c).lerp(F.c, z);
  _c.x = 0; _c.z = 0;   // camera locked on the character's centre line: wide pieces (tails, wings) and the idle sway never push her off-centre
  view.c.lerp(_c, k);
  view.h += (THREE.MathUtils.lerp(P.h, F.h, z) - view.h) * k;
  view.w += (THREE.MathUtils.lerp(P.w, F.w, z) - view.w) * k;

  // free area: from the top of the app to the sheet (its rounded corners overlap the stage a little)
  const top = app.getBoundingClientRect().top;
  const visH = SHOT ? H : clamp(sheet.getBoundingClientRect().top - top + 22, 140, H);
  const t = Math.tan(rad(FOV / 2));
  const d = Math.max(view.h / (2 * t * (visH / H)), view.w / (2 * t * (W / H)));
  camera.aspect = W / H;
  camera.setViewOffset(W, H, 0, (H - visH) / 2, W, H);
  const sp = Math.sin(view.pol);
  camera.position.set(view.c.x + d * Math.sin(view.az) * sp, view.c.y + d * Math.cos(view.pol), view.c.z + d * Math.cos(view.az) * sp);
  camera.lookAt(view.c);
}

// drag = turn left/right only (no tilt), two fingers / wheel = closer to the face, double tap = front view
const pointers = new Map();
let pinch = 0, spin = 0, lastMove = 0, backTimer = 0;
const pinchDist = () => { const [a, b] = [...pointers.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  spin = 0; clearTimeout(backTimer);
  if (pointers.size === 2) pinch = pinchDist();
});
canvas.addEventListener('pointermove', (e) => {
  const p = pointers.get(e.pointerId);
  if (!p) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y;
  p.x = e.clientX; p.y = e.clientY;
  if (pointers.size === 1) {
    const now = performance.now();
    const turn = LOCK ? TAU / clamp(W, 320, 900) : 0.0095;   // locked: one swipe across the screen = a full turn
    goal.az -= dx * turn;
    spin = LOCK ? 0 : (-dx * turn) / Math.max(0.008, (now - lastMove) / 1000);
    lastMove = now;   // vertical drag does nothing: the camera only turns left/right
  } else if (pointers.size === 2) {
    const d = pinchDist();
    setZoom(goal.zoom + (d - pinch) / 200);
    pinch = d;
  }
});
const release = (e) => {
  pointers.delete(e.pointerId);
  if (performance.now() - lastMove > 80) spin = 0;
  if (LOCK && !pointers.size) {   // let go: 2 s later she turns back to the front, the short way
    spin = 0; clearTimeout(backTimer);
    backTimer = setTimeout(() => { if (!pointers.size) goal.az = Math.round(goal.az / TAU) * TAU; }, 2000);
    return;
  }
  if (whole && !pointers.size) wholeFrame(loaded[current]);   // turned her: re-measure the zoom-out frame
};
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', release);
canvas.addEventListener('wheel', (e) => { e.preventDefault(); setZoom(goal.zoom - e.deltaY * 0.0016); }, { passive: false });
canvas.addEventListener('dblclick', () => { goal.az = Math.round(goal.az / TAU) * TAU; goal.tilt = 0; spin = 0; setZoom(0); });
function setZoom(z) {
  if (LOCK) { goal.zoom = 0; return; }
  goal.zoom = clamp(z, 0, 1);
  if (goal.zoom > 0) { setWhole(false); cancelAutoWhole(); }   // zooming in by hand wins over the automatic zoom-out
  faceBtn.setAttribute('aria-pressed', goal.zoom > 0.5 ? 'true' : 'false');
}
const roomBtn = $('room');
function setRoom(on, save = true) {
  roomOn = on; roomBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
  if (on) loadBackdrop().then(() => { if (backdrop) backdrop.visible = roomOn; }); else if (backdrop) backdrop.visible = false;
  if (!save) return;
  try { localStorage.setItem('podm_room', on ? '1' : '0'); } catch (err) { /* private mode: the address still keeps it */ }
  const u = new URL(location.href); if (on) u.searchParams.set('scene', SCENE_ID); else u.searchParams.delete('scene');
  history.replaceState(null, '', u);
}
roomBtn.onclick = () => setRoom(!roomOn);
roomBtn.setAttribute('aria-pressed', roomOn ? 'true' : 'false');
faceBtn.onclick = () => { cancelAutoWhole(); setZoom(goal.zoom > 0.5 ? 0 : 1); };
// zoom-out button: the whole body, whatever tab is open (a tab change or zooming in ends it)
// the frame is measured on the posed model (wide pieces like tails or wings swing with the idle), kept on her centre line
const _wv = new THREE.Vector3();
function wholeFrame(L) {
  if (!L) return;
  let x = 0.4, y0 = FLOOR_Y, y1 = FLOOR_Y + L.height;
  const ca = Math.cos(goal.az), sa = Math.sin(goal.az);   // across the screen at the current turn
  L.model.traverse((o) => {
    if (!o.isSkinnedMesh || !o.visible) return;
    const pos = o.geometry.attributes.position;
    for (let i = 0; i < pos.count; i += 5) {
      o.getVertexPosition(i, _wv); o.localToWorld(_wv);
      x = Math.max(x, Math.abs(_wv.x * ca - _wv.z * sa)); y0 = Math.min(y0, _wv.y); y1 = Math.max(y1, _wv.y);
    }
  });
  // framed on her height only (head pieces included); wide pieces such as tails may run off the sides
  L.focus.whole = { c: new THREE.Vector3(0, (y0 + y1) / 2, 0), h: (y1 - y0) * 1.38, w: 0.8, pol: rad(85) };
}
function setWhole(on) {
  if (LOCK) { whole = true; wholeFrame(loaded[current]); return; }   // locked camera = always the zoom-out frame
  whole = on;
  if (on) wholeFrame(loaded[current]);
  wholeBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
}
wholeBtn.onclick = () => { const on = !whole; setZoom(0); goal.tilt = 0; spin = 0; setWhole(on); };
if (LOCK) { faceBtn.style.display = 'none'; wholeBtn.style.display = 'none'; }   // locked camera: no zoom buttons

// ---------- pictures for the cards: rendered from the real models, so they follow every model update ----------
const thumbs = { body: {}, hair: PROF[START].thumbHair, tops: null, bottoms: null, shoes: null };
const thumbCam = new THREE.PerspectiveCamera(20, 1, 0.05, 40);
const thumbCanvas = document.createElement('canvas');
const jobs = [];
function snapshot(L, { only, box, az, pol, pad, white, centerOn }) {
  const S = Math.min(360, renderer.domElement.width, renderer.domElement.height), pr = renderer.getPixelRatio();
  const hidden = [];
  const hide = (o) => { if (o.visible) { hidden.push(o); o.visible = false; } };
  for (const o of Object.values(loaded)) if (o !== L) hide(o.model);
  hide(ground); hide(blob); if (backdrop) hide(backdrop);             // card pictures never show the room
  const prevColor = renderer.getClearColor(new THREE.Color()), prevAlpha = renderer.getClearAlpha();
  if (white) renderer.setClearColor(0xffffff, 1);                       // hairstyle cards: a pure white picture
  const wasVisible = L.model.visible;
  L.model.visible = true;
  // only: that one piece on its own (every other mesh of the character hidden, worn pieces included)
  if (only) { L.model.traverse((o) => { if (o.isMesh && o !== only) hide(o); }); only.visible = true; }
  L.pose(0); L.syncBlink();
  L.model.updateMatrixWorld(true);
  const c = (centerOn ? new THREE.Box3().setFromObject(centerOn) : box).getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3());   // centerOn: the picture is centred on that piece, the size comes from box (the same on every card)
  const d = (Math.max(s.y, s.x, s.z * 0.7) * pad) / (2 * Math.tan(rad(thumbCam.fov / 2)));
  thumbCam.position.set(c.x + d * Math.sin(az) * Math.sin(pol), c.y + d * Math.cos(pol), c.z + d * Math.cos(az) * Math.sin(pol));
  thumbCam.lookAt(c);
  renderer.setScissorTest(true);
  renderer.setViewport(0, 0, S / pr, S / pr); renderer.setScissor(0, 0, S / pr, S / pr);
  renderer.clear();
  renderer.render(scene, thumbCam);
  thumbCanvas.width = thumbCanvas.height = S;
  thumbCanvas.getContext('2d').drawImage(renderer.domElement, 0, renderer.domElement.height - S, S, S, 0, 0, S, S);
  renderer.setScissorTest(false);
  renderer.setViewport(0, 0, W, H);
  renderer.setClearColor(prevColor, prevAlpha);
  if (only) only.visible = false;
  for (const o of hidden) o.visible = true;
  L.model.visible = wasVisible;
  info.thumbs++;
  return thumbCanvas.toDataURL('image/png');
}
function queueThumbs(L, withOutfit) {
  thumbs.body[L.k] = VERS[L.k].icon;                                    // body type card: the female / male symbol
  if (!withOutfit) return;
  queueHairThumb(L, 'bun');
  for (const slot of ['tops', 'bottoms', 'shoes']) {
    const p = L.parts[slot];
    if (p) jobs.push(() => { thumbs[slot] = snapshot(L, { only: p.mesh, box: p.box, az: rad(24), pol: rad({ shoes: 62, bottoms: 88 }[slot] || 80), pad: 1.3 }); });
  }
}
// a hairstyle card (user order 7 Dec): the hairstyle only on pure white, centred, 3/4 front, the same size on every card; it follows the chosen hair colour
function queueHairThumb(L, id) {
  const store = profOf(L).thumbHair;                                     // this character's own hair pictures
  jobs.push(() => {
    const hairMesh = id === 'bun' ? (L.hairs.bun || L.hair) : L.hairs[id];
    if (!hairMesh) return;
    const box = L.headBox.clone();
    box.min.y -= 0.2; box.max.y += 0.09;
    const keep = L.hairSel;
    setHair(L, id);
    store[id] = snapshot(L, { only: hairMesh, box, az: rad(35), pol: rad(84), pad: 1.22, white: true, centerOn: hairMesh });
    setHair(L, keep);
  });
}
// the Body type card: a female symbol (♀) in the app's dark ink on the card background
const FEMALE_ICON = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-20 -8 140 140"><g fill="none" stroke="#121212" stroke-width="7" stroke-linecap="round">'
  + '<circle cx="50" cy="38" r="20"/><path d="M50 58v26M38 73h24"/></g></svg>')}`;
// ... and the male symbol (♂), the same size, ink and stroke
const MALE_ICON = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-20 -8 140 140"><g fill="none" stroke="#121212" stroke-width="7" stroke-linecap="round" stroke-linejoin="round">'
  + '<circle cx="44" cy="62" r="20"/><path d="M58 48L84 22M62 22H84V44"/></g></svg>')}`;
VERS[1].icon = FEMALE_ICON; VERS.boy.icon = MALE_ICON;

// ---------- sheet: tabs, cards, Next ----------
const TABS = ['body', 'hair', 'tops', 'bottoms', 'shoes'];
function setTabs() {                                                     // Head / Extras only when the catalog of the character on stage has such pieces
  TABS.length = 5;
  for (const t of OPTIONAL_TABS) {
    const has = !!catalog && catalog.items.some((it) => TAB_SLOTS[t](it.slot) && !it.hidden);
    if (has) TABS.push(t);
    document.querySelector(`#tabs button[data-tab="${t}"]`).hidden = !has;
  }
  $('tabs').classList.toggle('many', TABS.length > 5);
}
setTabs();
let pending = null;
let topLayer = 'top';                                                    // which layer the Tops tab lists: 'top' or 'outer'
// the hairstyle from the address (?hair=) is for the character that starts; applied once that file is in
PROF[START].wantHair = HAIRS.some((h) => h.id === Q.get('hair')) && Q.get('hair') !== 'bun' ? Q.get('hair') : null;
// Body type: the page variables take the profile of that character (catalog, colours, hairstyles, pictures, tabs)
function useProfile(g) {
  const P = PROF[g];
  catalog = P.catalog; colorList = P.colorList; HAIRS = P.hairs; look = P.look; thumbs.hair = P.thumbHair;
  info.colors = look; info.hairs = P.hairsLoaded;
  topLayer = 'top';
  setTabs();
  if (!TABS.includes(tab)) setTab('body', false);
}
function pickHair(id) {
  const L = loaded[current];
  if (!L || switching || (id !== 'bun' && !L.hairs[id])) return;
  setHair(L, id);
  const u = new URL(location.href);
  if (id === 'bun' || id === profOf(L).defaultHair) u.searchParams.delete('hair'); else u.searchParams.set('hair', id);
  history.replaceState(null, '', u);
  renderGrid();
}
function pickPiece(key) {
  const L = loaded[current], it = itemOf(key);
  if (!L || !it || switching) return;
  const optional = !['top', 'bottom', 'shoes'].includes(it.slot);
  if (optional && L.worn[it.slot] && L.worn[it.slot].key === key) { takeOffSlot(L, it.slot); armAutoWhole(); }   // tap again = take it off
  else {
    idleArmed = false; clearTimeout(idleTimer);
    // a jacket goes over the top she is wearing. Only over the default top it takes that off, once the jacket is really
    // on, and shows its own crop. The top worn before the jacket is remembered for when the jacket comes off.
    const before = it.slot === 'outer' && !L.worn.outer ? L.worn.top : null;
    if (before) L.beforeJacket = before.key;
    // (the same for a top that cannot be worn under a jacket: catalog entry "underOuter" marks those that can)
    const under = before && ((catalog.default && before.key === catalog.default.top) || !before.item.underOuter) ? before : null;
    // a top that cannot go under the jacket she is wearing (or putting on) takes the jacket off, once the top is on
    const alone = it.slot === 'top' && !it.underOuter;
    if (alone) delete L.loading.outer;
    wear(L, key).then(() => {
      if (under && L.worn.outer && L.worn.top === under && !L.loading.top) takeOffSlot(L, 'top');
      if (alone && L.worn.outer && L.worn.top && L.worn.top.key === key) takeOffSlot(L, 'outer');
      armAutoWhole();                                                      // count from when the piece is on
    });
  }
}
// after putting a piece on: 3 s with no touch -> zoom out to the whole body by itself
let idleTimer = 0, idleArmed = false;
function armAutoWhole() { idleArmed = true; restartIdle(); }
function restartIdle() {
  clearTimeout(idleTimer);
  if (!idleArmed || LOCK) return;
  idleTimer = setTimeout(() => {
    idleArmed = false;
    if (!whole && !pointers.size) { setZoom(0); goal.tilt = 0; setWhole(true); }
  }, 3000);
}
function cancelAutoWhole() { idleArmed = false; clearTimeout(idleTimer); }
for (const ev of ['pointerdown', 'wheel', 'keydown']) document.addEventListener(ev, restartIdle, { capture: true, passive: true });
function card({ img, selected, caption, busy, onPick, label, none, soon }) {
  const b = document.createElement('button');
  b.className = `card${selected ? ' sel' : ''}${busy ? ' busy' : ''}${none ? ' none' : ''}${soon ? ' soon' : ''}`;
  if (soon) { b.disabled = true; b.setAttribute('aria-disabled', 'true'); }
  if (none) b.textContent = none;
  b.setAttribute('role', 'option'); b.setAttribute('aria-selected', selected ? 'true' : 'false'); b.setAttribute('aria-label', label);
  if (img) { const i = new Image(); i.alt = ''; i.draggable = false; i.src = img; b.appendChild(i); }
  if (caption) { const s = document.createElement('span'); s.className = 'cap'; s.textContent = caption; b.appendChild(s); }
  if (onPick) b.onclick = onPick;
  return b;
}
// the Tops tab has two layers when the catalog has outer pieces: a small switch above the cards
function layerRow() {
  const row = document.createElement('div');
  row.className = 'layers'; row.setAttribute('role', 'group'); row.setAttribute('aria-label', 'Layer');
  for (const [slot, label] of [['top', 'Tops'], ['outer', 'Outer']]) {
    const b = document.createElement('button');
    b.className = topLayer === slot ? 'sel' : ''; b.textContent = label;
    b.setAttribute('aria-pressed', topLayer === slot ? 'true' : 'false');
    b.onclick = () => { topLayer = slot; grid.scrollTop = 0; renderGrid(); };
    row.appendChild(b);
  }
  return row;
}
// a row of colour dots on the Hair tab (hair colour, eye colour)
function swatchRow(kind) {
  const title = kind === 'hair' ? 'Hair color' : 'Eye color';
  const row = document.createElement('div');
  row.className = 'swatches'; row.setAttribute('role', 'group'); row.setAttribute('aria-label', title);
  const lbl = document.createElement('span');
  lbl.className = 'lbl'; lbl.textContent = title; row.appendChild(lbl);
  const P = PROF[VERS[current].gender], L = loaded[current], worn = kind === 'hair' && L && P.hairs.find((h) => h.id === L.hairSel);
  for (const c of colorList[kind]) {
    const sel = (kind === 'hair' ? hairColourOf(P, worn) : look[kind]) === c.id, s = (worn && worn.swatches && worn.swatches[c.id]) || c.swatch || {};
    const b = document.createElement('button');
    b.className = `sw${sel ? ' sel' : ''}${sel && colorLoading[kind] ? ' busy' : ''}`;
    b.setAttribute('aria-pressed', sel ? 'true' : 'false'); b.setAttribute('aria-label', `${title} ${c.name}`); b.title = c.name;
    b.style.background = kind === 'hair'
      ? `linear-gradient(135deg, ${s.light || s.mid} 0%, ${s.mid} 48%, ${s.shadow || s.mid} 100%)`
      : `radial-gradient(circle at 50% 56%, #1c1212 0 15%, ${s.mid} 17% 50%, ${s.rim || s.mid} 74%)`;
    b.onclick = () => pickColor(kind, c.id);
    row.appendChild(b);
  }
  return row;
}
function renderGrid() {
  grid.replaceChildren();
  if (tab === 'body') {
    for (const k of CARDS) {                                             // the girl (♀) and the boy (♂); a body that is not there yet is dimmed
      const V = VERS[k], name = `${V.short} ${V.label}`;
      grid.appendChild(card({ img: V.icon, selected: k === current, caption: V.ready ? name : 'Coming soon', label: V.ready ? `Body type ${name}` : `Body type ${name}, coming soon`,
        busy: pending === k, soon: !V.ready, onPick: V.ready ? () => pick(k) : null }));
    }
  } else if (tab === 'hair') {
    const L = loaded[current];
    const curHair = L && HAIRS.find((h) => h.id === L.hairSel);   // a hair with "noColors": true (catalog) hides the hair colour row
    if (colorList) for (const kind of ['hair']) if ((colorList[kind] || []).length > 1 && !(kind === 'hair' && curHair && curHair.noColors)) grid.appendChild(swatchRow(kind));
    for (const h of HAIRS) {
      if (h.id !== 'bun' && !(L && L.hairs[h.id])) continue;            // missing or still loading: no card
      grid.appendChild(card({ img: thumbs.hair[h.id], selected: L && L.hairSel === h.id, caption: h.label, label: `Hairstyle ${h.label}`,
        busy: !thumbs.hair[h.id], onPick: () => pickHair(h.id) }));
    }
  } else if (catalog) {
    const L = loaded[current];
    let has = TAB_SLOTS[tab], optional = OPTIONAL_TABS.includes(tab);
    if (tab === 'tops' && catalog.items.some((i) => i.slot === 'outer')) {
      grid.appendChild(layerRow());
      has = (s) => s === topLayer; optional = topLayer === 'outer';
    }
    const worn = L ? Object.values(L.worn).filter((p) => has(p.item.slot) && !p.item.hidden) : [];
    if (tab === 'tops' && topLayer === 'top' && L && L.worn.outer) {      // first choice under a jacket: its own crop
      grid.appendChild(card({ none: 'Jacket’s own', selected: !L.worn.top && !L.loading.top, label: 'The jacket’s own inner top',
        onPick: () => takeOffSlot(L, 'top') }));
    }
    if (optional) {
      grid.appendChild(card({ none: 'None', selected: L && !worn.length, label: 'None',
        onPick: () => { if (L) for (const s of new Set([...worn.map((p) => p.item.slot), ...Object.keys(L.loading).filter(has)])) takeOffSlot(L, s); } }));
    }
    const list = catalog.items.filter((i) => has(i.slot) && !i.hidden);
    for (const it of list) {
      grid.appendChild(card({ img: it.thumb, caption: setName(it), label: it.name, selected: worn.some((p) => p.key === it.key),
        busy: L && L.loading[it.slot] === it.key, onPick: () => pickPiece(it.key) }));
    }
    if (!list.length && !optional) grid.appendChild(card({ none: 'Coming soon', soon: true, label: 'No pieces for this body yet' }));   // e.g. the boy before his clothes are in
  } else {
    const names = { tops: 'Top', bottoms: 'Bottoms', shoes: 'Shoes' };
    grid.appendChild(card({ img: thumbs[tab], selected: true, busy: !thumbs[tab], label: `${names[tab]} of this outfit` }));
  }
}
function setTab(t, open = true) {
  tab = t;
  document.querySelectorAll('#tabs button').forEach((b) => b.setAttribute('aria-selected', b.dataset.tab === t ? 'true' : 'false'));
  nextBtn.textContent = TABS.indexOf(t) === TABS.length - 1 ? 'Done' : 'Next';
  goal.tilt = 0; setZoom(0); setWhole(false); cancelAutoWhole();
  if (open) sheet.classList.remove('collapsed');
  renderGrid();
}
document.querySelectorAll('#tabs button').forEach((b) => { b.onclick = () => setTab(b.dataset.tab); });
nextBtn.onclick = () => {
  const i = TABS.indexOf(tab);
  if (i < TABS.length - 1) setTab(TABS[i + 1]);
  else { setTab('body', false); sheet.classList.add('collapsed'); }
};
// the handle: tap to open / close, or drag it up / down
const grab = $('grab');
let grabY = null;
grab.addEventListener('pointerdown', (e) => { grabY = e.clientY; grab.setPointerCapture(e.pointerId); });
grab.addEventListener('pointerup', (e) => {
  if (grabY === null) return;
  const dy = e.clientY - grabY;
  grabY = null;
  if (Math.abs(dy) < 12) sheet.classList.toggle('collapsed');
  else sheet.classList.toggle('collapsed', dy > 0);
});
grab.addEventListener('pointercancel', () => { grabY = null; });

function show(k, switched = false) {
  current = k; pending = null; setBackLight(VERS[k].gender);
  for (const L of Object.values(loaded)) L.model.visible = L.k === k;
  loaded[k].pop = 0;
  pill.textContent = `${VERS[k].title} · ${VERS[k].label}`;
  const u = new URL(location.href);
  if (VERS[k].gender === 'girl') { u.searchParams.set('v', k); u.searchParams.delete('body'); }      // ?v=1 as before; the boy: ?body=boy
  else { u.searchParams.set('body', VERS[k].gender); u.searchParams.delete('v'); }
  history.replaceState(null, '', u);
  if (switched) {                                                        // the rest of the address follows the character on stage
    const L = loaded[k];
    info.outfit = Object.values(L.worn).map((p) => p.key).sort();
    syncOutfitUrl(L); syncLookUrl();
    const h = new URL(location.href);
    if (L.hairSel === 'bun' || L.hairSel === profOf(L).defaultHair) h.searchParams.delete('hair'); else h.searchParams.set('hair', L.hairSel);
    history.replaceState(null, '', h);
  }
  renderGrid();
}
// first time a body is on stage: its default outfit (the address only dresses the character that the page started with),
// its colours and the card pictures
const START_K = current;
async function dress(L) {
  await Promise.all([...(catalog ? startLook(L.k === START_K).map((k) => wear(L, k)) : []),   // dressed and coloured before the first frame
    ...(colorList ? ['hair', 'eye'].map((kind) => applyColor(L, kind)) : [])]);
  queueThumbs(L, true);
  L.dressed = true;
}
// Shader programs of a body that is not on stage are compiled in the background (KHR_parallel_shader_compile: the compile runs off the main
// thread), so the Body type tap does not stall on ~17 program links. Hidden meshes are compiled too (compile walks all of the model).
async function precompile(L) {
  if (SHOT || !renderer.compileAsync) return;
  try { await renderer.compileAsync(L.model, camera, scene); } catch (err) { /* only an optimisation */ }
}
const bodyLoads = {};                                                    // one load per body, whoever asks first
const ensureLoaded = (k, onProgress, low) => loaded[k] ? Promise.resolve(loaded[k]) : (bodyLoads[k] ||= loadVersion(k, onProgress, low).finally(() => { delete bodyLoads[k]; }));
let switching = false;                                                   // a Body type change is in progress: the sheet takes no other taps
async function pick(k) {
  if (switching || !VERS[k].ready || (k === current && !pending)) return;
  const was = VERS[current].gender;
  if (loaded[k] && loaded[k].dressed) { useProfile(VERS[k].gender); show(k, true); return; }
  switching = true; pending = k;
  if (tab !== 'body') setTab('body', false);
  renderGrid();
  try {
    const L = await ensureLoaded(k);
    useProfile(VERS[k].gender);                                          // so that its catalog, colours and hairstyles are the ones in use while it is dressed
    await dress(L);
    { const P = profOf(L), w = P.wantHair || P.defaultHair; if (w && P.hairs.some((h) => h.id === w && h.glb)) { L.hairsStarted = true; await loadHairs(L, w); } }
    await precompile(L);                                                 // the pieces that were just put on: linked without a stall before the first picture
    show(k, true);
    if (!L.hairsRest) { L.hairsRest = true; L.hairsStarted = true; loadHairs(L, null, true); }   // its other hairstyles in the background
  } catch (err) {
    info.errors.push(`${VERS[k].glb}: ${(err && err.message) || err}`);
    VERS[k].ready = false; pending = null;                               // the card goes back to "Coming soon"; the character on stage stays
    useProfile(was);
    renderGrid();
  } finally { switching = false; }
}

// ---------- start: the chosen body first, the other one in the background ----------
let clock = Number(Q.get('t') || 0) / (Number(Q.get('speed')) || VERS[current].speed || 1);   // &t = time in the animation
const playing = !Q.has('t') && !Q.has('paused');
renderGrid();
try {
  const first = await ensureLoaded(current, (p) => { prog.style.width = `${Math.round(p * 100)}%`; });
  await dress(first);
  { const P = profOf(first), w = P.wantHair || P.defaultHair; if (w && P.hairs.some((h) => h.id === w && h.glb)) { first.hairsStarted = true; await loadHairs(first, w); } }
  show(current);
  if (LOCK) setWhole(true);
  first.model.visible = true; updateCamera(0, true);
  await renderer.compileAsync(scene, camera);   // compile every shader in parallel before the first frame (was a 3.5-4 s freeze on the first draw)
  if (TABS.includes(Q.get('focus')) || (catalog && OPTIONAL_TABS.includes(Q.get('focus')))) setTab(Q.get('focus'));
  if (Q.get('focus') === 'face') setZoom(1);
  updateCamera(0, true);
  loadingEl.classList.add('done');
} catch (err) { fail(err); throw err; }

const timer = new THREE.Timer();
let frames = 0;
// average frame time each second: under ~40 fps -> a step less sharp; 3 s in a row over ~55 fps -> a step sharper
const perf = { t: 0, n: 0, good: 0 };
function adaptSharpness(real) {
  if (SHOT || Q.get('dpr') || document.hidden) return;
  perf.t += real; perf.n++;
  if (perf.t < 1) return;
  const avg = perf.t / perf.n; perf.t = 0; perf.n = 0;
  let next = dpr;
  if (avg > 1 / 40 && dpr > DPR_FLOOR) { next = Math.max(DPR_FLOOR, dpr - 0.25); perf.good = 0; }
  else if (avg < 1 / 55 && dpr < DPR_MAX) { if (++perf.good >= 3) { next = Math.min(DPR_MAX, dpr + 0.25); perf.good = 0; } }
  else perf.good = 0;
  if (next !== dpr) { dpr = next; renderer.setPixelRatio(dpr); renderer.setSize(W, H, false); info.dpr = dpr; }
}
renderer.setAnimationLoop((now) => {
  timer.update(now);
  const real = Math.min(timer.getDelta(), 1);                           // camera easing uses real time, so a slow tab still arrives
  const dt = Math.min(real, 0.1);
  if (playing) clock += dt;
  if (!pointers.size && Math.abs(spin) > 0.01) { goal.az += spin * dt; spin *= Math.exp(-dt * 4.5); }
  if (jobs.length) { jobs.shift()(); if (!jobs.length) renderGrid(); }   // one card picture per frame, no start-up freeze
  adaptSharpness(real);
  const L = loaded[current];
  const fy = L.floorY ?? FLOOR_Y;
  if (ground.position.y !== fy) { ground.position.y = fy; blob.position.y = fy + 0.002; }
  L.pose(clock); L.syncBlink();
  shoeFollow(L);
  // swinging parts (braids, outfit springs) in real time, so they still settle when paused; one world update for all of them
  const sps = Object.values(L.worn).map((p) => p.spring).filter(Boolean);
  if (L.springs[L.hairSel]) sps.push(L.springs[L.hairSel]);
  if (sps.length) { L.model.updateMatrixWorld(true); for (const s of sps) s.update(real, true); }
  if (L.pop < 1) {                                                      // small "pop" when the body type changes
    L.pop = Math.min(1, L.pop + dt / 0.32);
    const e = 1 - Math.pow(1 - L.pop, 3);
    L.model.scale.setScalar(0.93 + 0.07 * e);
  }
  updateCamera(real, SHOT);
  if (backdrop) { backdrop.rotation.y = view.az; backdrop.position.y = fy - 0.002; }   // ?scene=: the room stays behind her while the camera turns
  renderer.render(scene, camera);
  if (++frames === 3) { info.ready = true; readyResolve(); if (roomOn && !SHOT) loadBackdrop(); }   // the room loads after the character is on screen
});

loaded[current].hairsStarted = true; loaded[current].hairsRest = true;
for (const k of ORDER) {
  if (loaded[k]) continue;
  try {
    await bgReady(1500);                                               // the other body (girl page: the boy; boy page: the girl): after the first picture, low priority, not on the tap
    const Lk = await ensureLoaded(k, null, true);
    queueThumbs(Lk, false);
    await precompile(Lk);
    // its default outfit and hairstyle are fetched into the browser cache too (nothing is built from them yet), so its card tap is only decoding
    const P = PROF[VERS[k].gender], items = (P.catalog && P.catalog.items) || [];
    const want = Object.values((P.catalog && P.catalog.default) || {}).map((key) => (items.find((i) => i.key === key) || {}).glb);
    const hh = P.hairs.find((h) => h.id === (P.defaultHair || 'bun')); if (hh) want.push(hh.glb);
    for (const u of want.filter(Boolean)) { await bgReady(0); await fetch(u, { priority: 'low' }).then((r) => r.arrayBuffer()).catch(() => {}); }
  } catch (err) { info.errors.push(`${VERS[k].glb}: ${(err && err.message) || err}`); }
}
await loadHairs(loaded[current], null, true);                          // hairstyles of the shown character, in the background (after the first picture)
