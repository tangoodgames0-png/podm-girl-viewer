// Tuck mask: a bottom never shows through the top worn with it. Render only: no garment or body file changes, body untouched.
// For the worn top a "hem map" is read from its rest (bind) shape: per direction around the body, the lowest height of the
// cloth that runs unbroken down from the chest. On the bottom every vertex gets its height above (hem + overlap); fragments
// above are not drawn. The value sits on the garment itself, so it follows the animation with nothing to update per frame.
// A direction the top does not cover (open front, nothing at chest height) is never clipped; a crop top ends above the
// waistband, so nothing is clipped there either. Hanging details below a gap (ribbons, tails) do not count as hem.
// Details that may sit over a top (catalog entry "tuckKeep": boxes [[min], [max]] in rest space, metres, y up) are never
// clipped: a loose part of the bottom whose centre lies in a box keeps all its vertices.
import * as THREE from 'three';

export const TUCK = {
  overlap: 0.022,   // m of bottom kept above the top's hem, so no gap can open at the hem line (12 mm left gaps mid-motion)
  bins: 72,         // directions around the body
  cell: 0.004,      // m, height step of the hem map
  gap: 2,           // empty cells that still count as unbroken cloth
  chest: 0.78,      // m, rest height the cloth must reach to count as the top's body
  zc: 0.005,        // m, body axis (front/back), x = 0
  low: 0.40, high: 1.00,
  floor: 0.60,      // m, never clipped below this (lowest tight-top hem): long coats and dresses leave the legs alone
  long: 0.58,       // m, a top whose middle hem is below this is a long coat / dress: nothing is clipped under it (its open panels would show skin)
  crop: 0.695,      // m, a hem above this is a crop top / open gap there: nothing is clipped in that direction
  edge: 2,          // directions (5 deg each) next to an open one that are left alone too (jacket front edges)
  snug: 0.03,       // m, only cloth this close to the body counts as covering it (not hanging sleeves or ribbons)
};
export const tuckOn = { value: 1 };

const ARM = /Upperarm|Forearm|Hand|Index|Mid\d|Ring|Pinky|Thumb|Elbow/;
const binPos = (x, z) => (Math.atan2(x, z - TUCK.zc) + Math.PI) / (2 * Math.PI) * TUCK.bins;

// rest positions of a skinned mesh (bind space)
function restOf(m) {
  const p = m.geometry.attributes.position, out = new Float32Array(p.count * 3), v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(m.bindMatrix); out[i * 3] = v.x; out[i * 3 + 1] = v.y; out[i * 3 + 2] = v.z; }
  return out;
}

// walk the surface of a skinned mesh in its rest shape (about every 3 mm), arms left out
function samples(m, each) {
  const { low, high } = TUCK, g = m.geometry, pos = restOf(m), idx = g.index ? g.index.array : null, count = idx ? idx.length : g.attributes.position.count;
  const si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
  const armBone = m.skeleton.bones.map((b) => ARM.test(b.name));
  const isArm = (i) => { let w = 0; for (let j = 0; j < 4; j++) if (armBone[si.getComponent(i, j)]) w += sw.getComponent(i, j); return w > 0.5; };
  for (let t = 0; t < count; t += 3) {
    const a = idx ? idx[t] : t, b = idx ? idx[t + 1] : t + 1, c = idx ? idx[t + 2] : t + 2;
    const ax = pos[a * 3], ay = pos[a * 3 + 1], az = pos[a * 3 + 2];
    const ux = pos[b * 3] - ax, uy = pos[b * 3 + 1] - ay, uz = pos[b * 3 + 2] - az;
    const vx = pos[c * 3] - ax, vy = pos[c * 3 + 1] - ay, vz = pos[c * 3 + 2] - az;
    if (Math.max(ay, ay + uy, ay + vy) < low || Math.min(ay, ay + uy, ay + vy) > high) continue;
    if (isArm(a) && isArm(b) && isArm(c)) continue;
    const n = Math.min(40, Math.max(1, Math.ceil(Math.max(Math.hypot(ux, uy, uz), Math.hypot(vx, vy, vz), Math.hypot(ux - vx, uy - vy, uz - vz)) / 0.003)));
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n - i; j++) {
      const s = i / n, r = j / n;
      each(ax + ux * s + vx * r, ay + uy * s + vy * r, az + uz * s + vz * r);
    }
  }
}
// map cell of a point, -1 outside the heights of the map
const cellOf = (x, y, z) => {
  const rows = Math.ceil((TUCK.high - TUCK.low) / TUCK.cell), row = Math.floor((y - TUCK.low) / TUCK.cell);
  return row < 0 || row >= rows ? -1 : (Math.floor(binPos(x, z)) % TUCK.bins) * rows + row;
};
const radius = (x, z) => Math.hypot(x, z - TUCK.zc);

// hem height per direction; Infinity = the top does not cover that direction. body = the character's skin mesh.
// item = the top's catalog entry: "tuckCrop" (m) raises the height above which a hem counts as open for a top whose own hem
// curves high; "tuckFront": [half angle in degrees, overlap in m] a smaller overlap at the front where bottoms push through
export function hemOf(meshes, body, item = {}) {
  const crop = item.tuckCrop || TUCK.crop;
  const { bins, cell, gap, chest, low, high, snug } = TUCK, rows = Math.ceil((high - low) / cell);
  const reach = new Float32Array(bins * rows);                           // how far out the body itself goes
  if (body) samples(body, (x, y, z) => { const i = cellOf(x, y, z); if (i >= 0) reach[i] = Math.max(reach[i], radius(x, z)); });
  const occ = new Uint8Array(bins * rows);
  for (const m of meshes) samples(m, (x, y, z) => {
    const i = cellOf(x, y, z);
    if (i >= 0 && (!reach[i] || radius(x, z) <= reach[i] + snug)) occ[i] = 1;
  });
  const hem = new Float64Array(bins).fill(Infinity), chestRow = Math.floor((chest - low) / cell);
  for (let k = 0; k < bins; k++) {
    let start = -1, last = -1;
    for (let row = 0; row <= rows; row++) {
      const on = row < rows && occ[k * rows + row];
      if (on) { if (start < 0) start = row; last = row; continue; }
      if (start >= 0 && (row - last > gap || row === rows)) {
        if (last >= chestRow) { const h = low + start * cell; if (h <= crop) hem[k] = h; break; }
        start = -1;
      }
    }
  }
  hem.front = item.tuckFront || null;
  return hem;
}

// cut height per direction: hem + overlap, smoothed with the covered neighbours (never lower than the direction's own)
function cutOf(hem) {
  const n = hem.length, at = (k) => hem[(k + n) % n];
  const covered = [...hem].filter((h) => h !== Infinity).sort((a, b) => a - b);
  const isLong = covered[covered.length >> 1] < TUCK.long;
  return Array.from(hem, (h, k) => {
    if (isLong) return Infinity;
    for (let d = -TUCK.edge; d <= TUCK.edge; d++) if (at(k + d) === Infinity) return Infinity;
    const mean = (at(k - 1) + h + at(k + 1)) / 3;
    const front = hem.front && Math.abs((k + 0.5) / n * 360 - 180) <= hem.front[0];
    return Math.max(TUCK.floor, Math.max(h, mean) + (front ? hem.front[1] : TUCK.overlap));
  });
}

// vertices of the loose parts whose centre lies in a box. weld: parts are joined by position (a really loose part);
// otherwise by shared vertex only (a texture island of a part that is one piece with the rest)
function keptVertices(m, pos, boxes, weldParts = true) {
  const kept = new Uint8Array(pos.length / 3);
  if (!boxes || !boxes.length) return kept;
  const n = kept.length, idx = m.geometry.index.array, weld = new Int32Array(n), ids = new Map();
  for (let i = 0; i < n; i++) {
    const key = !weldParts ? i : `${Math.round(pos[i * 3] * 5000)},${Math.round(pos[i * 3 + 1] * 5000)},${Math.round(pos[i * 3 + 2] * 5000)}`;
    if (!ids.has(key)) ids.set(key, ids.size);
    weld[i] = ids.get(key);
  }
  const par = new Int32Array(ids.size).map((_, i) => i);
  const find = (a) => { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a]; } return a; };
  for (let t = 0; t < idx.length; t += 3) { const a = find(weld[idx[t]]); par[find(weld[idx[t + 1]])] = a; par[find(weld[idx[t + 2]])] = a; }
  const part = new Map(), v = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const r = find(weld[i]);
    if (!part.has(r)) part.set(r, new THREE.Box3());
    part.get(r).expandByPoint(v.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]));
  }
  const inBox = new Map();
  for (const [r, b] of part) {
    b.getCenter(c);
    const box = boxes.find(([lo, hi]) => c.x >= lo[0] && c.x <= hi[0] && c.y >= lo[1] && c.y <= hi[1] && c.z >= lo[2] && c.z <= hi[2]);
    if (box) inBox.set(r, box[2] ?? Infinity);                           // a third value: only the part behind that depth stays
  }
  for (let i = 0; i < n; i++) if (pos[i * 3 + 2] < inBox.get(find(weld[i]))) kept[i] = 1;
  return kept;
}

// write the mask on a bottom for the hem maps of the layers worn above it ([] = nothing is clipped).
// With two layers the lowest covering one decides, per direction.
// vertices inside a box of the worn top's "tuckSpare" (rest space, m) are never clipped: spots where that top itself dips
// into the skin in some frames and the bottom is what hides it
const spared = (x, y, z, boxes) => !!boxes && boxes.some(([lo, hi]) => x >= lo[0] && x <= hi[0] && y >= lo[1] && y <= hi[1] && z >= lo[2] && z <= hi[2]);
export function tuckBottom(piece, hems, spare) {
  if (!Array.isArray(hems)) hems = hems ? [hems] : [];                  // one hem map or none, as before layers
  const cuts = hems.map(cutOf);
  const cut = cuts.length ? cuts[0].map((_, k) => Math.min(...cuts.map((c) => c[k]))) : null;
  for (const m of piece.meshes) {
    const attr = m.geometry.attributes.podmTuck, a = attr.array;
    a.fill(-1);
    if (cut) {
      const pos = restOf(m), kept = keptVertices(m, pos, piece.item.tuckKeep), n = cut.length;
      for (let i = 0; i < a.length; i++) {
        if (kept[i]) continue;
        const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
        if (spared(x, y, z, spare)) continue;
        const f = binPos(x, z) - 0.5, k0 = (Math.floor(f) + n) % n, k1 = (k0 + 1) % n, s = f - Math.floor(f);
        const near = s < 0.5 ? cut[k0] : cut[k1];
        if (near === Infinity) continue;
        const h = cut[k0] !== Infinity && cut[k1] !== Infinity ? cut[k0] * (1 - s) + cut[k1] * s : near;
        a[i] = Math.max(-1, y - h);
        // bottom entry "tuckTrim": [[[min], [max], by]]: in the box the cut sits `by` metres lower (a fleck just above a hem)
        for (const [lo, hi, by] of piece.item.tuckTrim || []) if (spared(x, y, z, [[lo, hi]])) a[i] += by;
      }
    }
    attr.needsUpdate = true;
  }
}

function patch(material) {
  const before = material.onBeforeCompile, key = material.customProgramCacheKey();
  material.onBeforeCompile = (s, r) => {
    before.call(material, s, r);
    s.uniforms.uTuckOn = tuckOn;
    s.vertexShader = 'attribute float podmTuck; varying float vTuck;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vTuck = podmTuck;');
    s.fragmentShader = 'uniform float uTuckOn; varying float vTuck;\n' +
      s.fragmentShader.replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n if (uTuckOn > 0.5 && vTuck > 0.0) discard;');
  };
  material.customProgramCacheKey = () => `${key}-tuck`;
  material.needsUpdate = true;
}

export const prepareBottom = (meshes) => prepareMask(meshes);
// prepare a freshly bound bottom or inner-top piece: the mask attribute, its materials and a matching shadow material
export function prepareMask(meshes) {
  for (const m of meshes) {
    m.geometry.setAttribute('podmTuck', new THREE.BufferAttribute(new Float32Array(m.geometry.attributes.position.count).fill(-1), 1));
    for (const mat of [].concat(m.material)) patch(mat);
    const depth = new THREE.MeshDepthMaterial();   // the clipped part casts no shadow either (same shadow pass as before)
    patch(depth);
    m.customDepthMaterial = depth;
  }
}

// ---------- layered tops: an outer top (jacket) is worn over an inner top ----------
// A vertex of the inner top is covered when outer cloth lies on the line through it that points away from the body (rest
// shape). Where the outer does not cover (front opening, below its hem, neck) the inner top stays, plus a small overlap.
export const LAYER = {
  cell: 0.006,      // m, grid of the outer top's surface
  step: 0.003,      // m, step along the line
  inward: 0.035,    // m, outer cloth this far below a point of the inner top: the inner pokes through there
  outward: 0.075,   // m, outer cloth this far above it covers it (puffy sleeves and hoods stand off far)
  skin: 0.006,      // m, slack of the "down to the skin" limit below a point
  margin: 0.045,      // m of inner top kept next to any place that is not covered
  size: 384,        // texels of the mask picture each way
  hemKeep: 0.03,    // m of inner top above the outer's lower hem that is never hidden (the hem swings as she moves)
  torso: 0.5,       // arm weight below which only the torso cloth of the outer counts
  sinkNear: 0.008,  // m, kept inner cloth with outer cloth no more than this above it (or below it) is drawn closer to the skin
  sinkKeep: 0.004,  // m left between a moved vertex and the skin
  sinkMax: 0.000,   // m, most a vertex is moved
  lift: 0.06,       // m, where the inner top shows, the outer wins over anything this close in front of it
  pit: 0.05,        // arm weight above which (up to the sleeve, 0.92) the inner is never hidden: the armpit opens as the arm lifts
  pitTop: 9,        // m, rest height up to which that armpit rule applies (above it is the top of the shoulder)
  tightX: 0.128,    // m, |x| in the rest pose beyond which a vertex of the inner counts as sleeve
  tightKeep: 0.002, // m left between the sleeve and the skin
  tightMax: 0.04,   // m, most a sleeve vertex is drawn in (both outer tops have long sleeves)
  pokeFront: 0.5,   // forward part of the skin normal there: the front of the chest only (at the armpit it opened skin)
  pokeY: 0.80,      // m, rest height above which that is done (lower, the bottom would come through the inner)
  pokeSink: 0.022,  // m, how far out of the outer a point may be and still be drawn back under it
  collarY: 0.91,    // m, rest height from which (within neckX) the inner is never moved: its neckline
  neckY: 0.87,      // m, rest height from which (within neckX of the middle) the inner is never hidden: a hood stands off
  neckX: 0.11,      //    from the neck and covers nothing seen from the side
  tightY: 0.78,     // m, lowest rest height the tightX rule applies at (below it that distance is the hip, not a sleeve)
  pokeMargin: 0.022, // m, the same next to open places for points that already stick through the outer
  topY: 0.97,       // m, rest height from which the top of the shoulder (behind topZ, beyond topX from the middle) is not
  topZ: 0.02,       //    drawn under a jacket: straps and sleeve heads stood up out of it there. A jacket's catalog
                    //    entry "coverTopZ" / "coverTopY" moves those lines (Varsity; on Cloud the same showed skin)
  topX: 0.05,
  backZ: 0.0,       // m from the body axis: inner torso cloth behind this is drawn in under the jacket (it stood past its outline)
  backFade: 0.03,   // m over which that fades in, front to back and up from the hem
  backHem: 0.02,    // m above the jacket's lower hem where it starts, so the inner's hem below a cropped jacket stays as it is
  backKeep: 0.003,  // m left between such a vertex and the skin
  backMax: 0.03,    // m, most it is drawn in
  backTop: 0.95,    // m, rest height up to which it applies
  backArm: 0.85,    // arm weight below which a vertex counts (the armpit and shoulder blade)
  backX: 0.08,      // m, lower than backXTop only this far from the middle: drawn in at the sides it showed skin beside the arm
  backXTop: 0.85,   // m, rest height
};
const armVertices = (m) => {
  const si = m.geometry.attributes.skinIndex, sw = m.geometry.attributes.skinWeight, arm = m.skeleton.bones.map((b) => ARM.test(b.name));
  const out = new Uint8Array(si.count), share = new Float32Array(si.count);
  for (let i = 0; i < si.count; i++) { let w = 0; for (let j = 0; j < 4; j++) if (arm[si.getComponent(i, j)]) w += sw.getComponent(i, j); share[i] = w; out[i] = w > 0.5 ? 1 : 0; }
  out.share = share;
  return out;
};
const key = (x, y, z, c) => (Math.floor(x / c) + 500) * 1000000 + (Math.floor(y / c) + 500) * 1000 + Math.floor(z / c) + 500;

// the crop top modelled into a jacket (catalog entry "innerCrop": { weld, boxes }): 1 per vertex that belongs to it
const cropFlags = (m, item) => keptVertices(m, restOf(m), item.innerCrop && item.innerCrop.boxes, !!(item.innerCrop && item.innerCrop.weld));
// hide or show that crop (drawn only while no real inner top is worn)
export function tuckCrop(outer, hide) {
  for (const m of outer.meshes) {
    const attr = m.geometry.attributes.podmTuck, flags = (m.userData.podmCrop ||= cropFlags(m, outer.item));
    for (let i = 0; i < flags.length; i++) attr.array[i] = hide && flags[i] ? 1 : -1;
    attr.needsUpdate = true;
  }
}
const angleBin = (x, z) => Math.min(35, Math.floor((Math.atan2(x, z - TUCK.zc) + Math.PI) / (2 * Math.PI) * 36));
// surface of the outer top as filled grid cells, torso and sleeves apart (a hanging sleeve does not cover the side of the body)
function surfaceOf(meshes, item) {
  const sets = [new Set(), new Set()], c = LAYER.cell, from = item.coverFrom ?? -1e9, low = new Array(36).fill(Infinity);
  // item.coverFrom: outer cloth below this height (belt, hanging ribbons) hides nothing
  for (const m of meshes) {
    const pos = restOf(m), arm = armVertices(m), crop = cropFlags(m, item), g = m.geometry, idx = g.index ? g.index.array : null, count = idx ? idx.length : g.attributes.position.count;
    for (let t = 0; t < count; t += 3) {
      const a = idx ? idx[t] : t, b = idx ? idx[t + 1] : t + 1, d = idx ? idx[t + 2] : t + 2;
      if (crop[a] && crop[b] && crop[d]) continue;                       // hidden while an inner top is worn
      if (Math.max(pos[a * 3 + 1], pos[b * 3 + 1], pos[d * 3 + 1]) < from) continue;
      const n = arm[a] + arm[b] + arm[d];                                // a triangle at the shoulder counts for both
      const ax = pos[a * 3], ay = pos[a * 3 + 1], az = pos[a * 3 + 2];
      const ux = pos[b * 3] - ax, uy = pos[b * 3 + 1] - ay, uz = pos[b * 3 + 2] - az;
      const vx = pos[d * 3] - ax, vy = pos[d * 3 + 1] - ay, vz = pos[d * 3 + 2] - az;
      const k = Math.min(40, Math.max(1, Math.ceil(Math.max(Math.hypot(ux, uy, uz), Math.hypot(vx, vy, vz), Math.hypot(ux - vx, uy - vy, uz - vz)) / 0.003)));
      for (let i = 0; i <= k; i++) for (let j = 0; j <= k - i; j++) {
        const s = i / k, r = j / k, x = ax + ux * s + vx * r, y = ay + uy * s + vy * r, z = az + uz * s + vz * r, cell = key(x, y, z, c);
        if (n === 0) { const q = angleBin(x, z); if (y < low[q]) low[q] = y; }
        if (n < 3) sets[0].add(cell);
        if (n > 0) sets[1].add(cell);
      }
    }
  }
  // lower hem per direction, smoothed with the neighbours (the higher of three: a single hanging tip is not the hem)
  sets.low = low.map((_, i) => { const v = [low[(i + 35) % 36], low[i], low[(i + 1) % 36]].sort((a, b) => a - b); return v[1]; });
  return sets;
}
// outward direction of the body next to a point: the skin normal of the nearest body vertex
function bodyDirections(body) {
  const pos = restOf(body), nor = body.geometry.attributes.normal, c = 0.02, grid = new Map(), n = new THREE.Vector3();
  const normals = new Float32Array(pos.length);
  for (let i = 0; i < pos.length / 3; i++) {
    n.fromBufferAttribute(nor, i).transformDirection(body.bindMatrix);
    normals[i * 3] = n.x; normals[i * 3 + 1] = n.y; normals[i * 3 + 2] = n.z;
    const k = key(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2], c);
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(i);
  }
  return (x, y, z) => {
    for (const ring of [1, 3, 6]) {
      let best = -1, bd = Infinity;
      for (let a = -ring; a <= ring; a++) for (let b = -ring; b <= ring; b++) for (let d = -ring; d <= ring; d++) {
        const list = grid.get(key(x + a * c, y + b * c, z + d * c, c));
        if (list) for (const i of list) { const q = (pos[i * 3] - x) ** 2 + (pos[i * 3 + 1] - y) ** 2 + (pos[i * 3 + 2] - z) ** 2; if (q < bd) { bd = q; best = i; } }
      }
      if (best >= 0) {
        const nx = normals[best * 3], ny = normals[best * 3 + 1], nz = normals[best * 3 + 2];
        return [nx, ny, nz, Math.max(0, (x - pos[best * 3]) * nx + (y - pos[best * 3 + 1]) * ny + (z - pos[best * 3 + 2]) * nz)];
      }
    }
    return null;
  };
}
// The mask of the inner top is a picture in its own texture layout (fine enough for a low-poly garment): 255 = hidden under
// the outer top. Every texel is a point of the inner top (rest shape): 'under' = outer cloth above it, 'poke' = outer cloth
// only below it (the inner sticks through: hidden, the outer shows there), 'open' = neither. A point is hidden when it
// pokes through, or is under and not within the margin of an open point.
const emptyMask = new THREE.DataTexture(new Uint8Array([0]), 1, 1, THREE.RedFormat);
emptyMask.needsUpdate = true;
function coverMask(inner, outer, body) {
  const { step, inward, outward, margin, cell, size: N } = LAYER;
  const sets = surfaceOf(outer.meshes, outer.item), dir = bodyDirections(body), dirs = new Map();
  const found = (s, x, y, z, d, from, to) => {
    for (let k = from; k <= to; k += step) { const c = key(x + d[0] * k, y + d[1] * k, z + d[2] * k, cell); if ((s !== 1 && sets[0].has(c)) || (s !== 0 && sets[1].has(c))) return true; }
    return false;
  };
  const cls = new Uint8Array(N * N), at = new Float32Array(N * N * 3), open = new Map(), openSeen = new Set(), pit = new Uint8Array(N * N);   // cls 1 under, 2 poke, 3 open
  for (const m of inner.meshes) {
    const pos = restOf(m), arm = armVertices(m), uv = m.geometry.attributes.uv, idx = m.geometry.index.array;
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t], b = idx[t + 1], c = idx[t + 2], w = (arm.share[a] + arm.share[b] + arm.share[c]) / 3;
      const side = w < LAYER.torso ? 0 : w > 0.92 ? 1 : 2;                      // 2 = shoulder: torso and sleeve of the outer count
      const ax = uv.getX(a) * N, ay = uv.getY(a) * N, bx = uv.getX(b) * N - ax, by = uv.getY(b) * N - ay, cx = uv.getX(c) * N - ax, cy = uv.getY(c) * N - ay;
      const det = bx * cy - cx * by;
      if (Math.abs(det) < 1e-9) continue;
      const x0 = Math.max(0, Math.floor(ax + Math.min(0, bx, cx))), x1 = Math.min(N - 1, Math.ceil(ax + Math.max(0, bx, cx)));
      const y0 = Math.max(0, Math.floor(ay + Math.min(0, by, cy))), y1 = Math.min(N - 1, Math.ceil(ay + Math.max(0, by, cy)));
      for (let py = y0; py <= y1; py++) for (let px = x0; px <= x1; px++) {
        const dx = px + 0.5 - ax, dy = py + 0.5 - ay, s = (dx * cy - cx * dy) / det, r = (bx * dy - dx * by) / det;
        if (s < -0.02 || r < -0.02 || s + r > 1.02) continue;
        const i = py * N + px;
        if (cls[i]) continue;
        const x = pos[a * 3] + (pos[b * 3] - pos[a * 3]) * s + (pos[c * 3] - pos[a * 3]) * r;
        const y = pos[a * 3 + 1] + (pos[b * 3 + 1] - pos[a * 3 + 1]) * s + (pos[c * 3 + 1] - pos[a * 3 + 1]) * r;
        const z = pos[a * 3 + 2] + (pos[b * 3 + 2] - pos[a * 3 + 2]) * s + (pos[c * 3 + 2] - pos[a * 3 + 2]) * r;
        at[i * 3] = x; at[i * 3 + 1] = y; at[i * 3 + 2] = z;
        if (w > LAYER.pit && w <= 0.92 && y < LAYER.pitTop) pit[i] = 1;
        const k = key(x, y, z, 0.008);
        let d = dirs.get(k);
        if (d === undefined) dirs.set(k, (d = dir(x, y, z)));
        if (d && found(side, x, y, z, d, -0.004, outward)) cls[i] = 1;
        // below the point only down to the skin: cloth inside the body covers nothing
        else if (d && found(side, x, y, z, d, -Math.min(inward, d[3] + LAYER.skin), -0.004)) cls[i] = 2;
        else {
          cls[i] = 3;
          const fine = key(x, y, z, 0.006);                               // one open point per 6 mm is enough
          if (openSeen.has(fine)) continue;
          openSeen.add(fine);
          const o = key(x, y, z, margin);
          if (!open.has(o)) open.set(o, []);
          open.get(o).push(x, y, z);
        }
      }
    }
  }
  // a real opening is an area: an open point with hardly any other near it is noise of the line test and is dropped
  const countNear = (x, y, z, r, enough) => {
    let n = 0;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let d = -1; d <= 1; d++) {
      const l = open.get(key(x + a * margin, y + b * margin, z + d * margin, margin));
      if (l) for (let i = 0; i < l.length; i += 3) if ((l[i] - x) ** 2 + (l[i + 1] - y) ** 2 + (l[i + 2] - z) ** 2 < r * r && ++n >= enough) return n;
    }
    return n;
  };
  const real = new Map();
  for (const [k, l] of open) for (let i = 0; i < l.length; i += 3) if (countNear(l[i], l[i + 1], l[i + 2], 0.012, 5) >= 5) { if (!real.has(k)) real.set(k, []); real.get(k).push(l[i], l[i + 1], l[i + 2]); }
  const nearOpen = (x, y, z, r) => {
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let d = -1; d <= 1; d++) {
      const l = real.get(key(x + a * margin, y + b * margin, z + d * margin, margin));
      if (l) for (let i = 0; i < l.length; i += 3) if ((l[i] - x) ** 2 + (l[i + 1] - y) ** 2 + (l[i + 2] - z) ** 2 < r * r) return true;
    }
    return false;
  };
  let data = new Uint8Array(N * N), set = new Uint8Array(N * N);
  for (let i = 0; i < N * N; i++) {
    if (!cls[i]) continue;
    set[i] = 1;
    const hem = sets.low[angleBin(at[i * 3], at[i * 3 + 2])];
    const neck = at[i * 3 + 1] > LAYER.neckY && Math.abs(at[i * 3]) < LAYER.neckX;
    if (!neck && !pit[i] && at[i * 3 + 1] > hem + LAYER.hemKeep && !nearOpen(at[i * 3], at[i * 3 + 1], at[i * 3 + 2], cls[i] === 2 ? LAYER.pokeMargin : margin)) data[i] = 255;
    if (at[i * 3 + 1] > (outer.item.coverTopY ?? LAYER.topY) && at[i * 3 + 2] - TUCK.zc < (outer.item.coverTopZ ?? LAYER.topZ) && Math.abs(at[i * 3]) > LAYER.topX) data[i] = 255;
  }
  for (let pass = 0; pass < 2; pass++) {                                  // no single-texel speckle: the neighbours decide
    const next = data.slice();
    for (let i = N; i < N * N - N; i++) {
      if (!set[i]) continue;
      let on = 0, all = 0;
      for (const j of [i - 1, i + 1, i - N, i + N, i - N - 1, i - N + 1, i + N - 1, i + N + 1]) if (set[j]) { all++; if (data[j]) on++; }
      if (all >= 5 && on >= all - 1) next[i] = 255; else if (all >= 5 && on <= 1) next[i] = 0;
    }
    data = next;
  }
  for (let pass = 0; pass < 3; pass++) {                                  // pad the texture islands so their edges do not bleed
    const next = data.slice(), nset = set.slice();
    for (let i = 0; i < N * N; i++) {
      if (set[i]) continue;
      for (const j of [i - 1, i + 1, i - N, i + N]) if (j >= 0 && j < N * N && set[j]) { next[i] = data[j]; nset[i] = 1; break; }
    }
    data = next; set = nset;
  }
  const tex = new THREE.DataTexture(data, N, N, THREE.RedFormat);
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  // what stays near an opening but lies against or outside the outer is drawn closer to the skin, so it does not show through
  const sink = inner.meshes.map((m) => {
    const pos = restOf(m), arm = armVertices(m), out = new Float32Array(pos.length), inverse = new THREE.Matrix3().setFromMatrix4(m.bindMatrixInverse), v = new THREE.Vector3();
    for (let i = 0; i < pos.length / 3; i++) {
      const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2], d = dir(x, y, z), w = arm.share[i];
      if (!d) continue;
      // the back and sides of the torso, under the jacket
      const ramp = (t) => Math.min(1, Math.max(0, t / LAYER.backFade));
      const back = w < LAYER.backArm && y < LAYER.backTop && (y >= LAYER.backXTop || Math.abs(x) < LAYER.backX) ? ramp(LAYER.backZ - (z - TUCK.zc)) * ramp(y - sets.low[angleBin(x, z)] - LAYER.backHem) * Math.min(LAYER.backMax, Math.max(0, d[3] - LAYER.backKeep)) : 0;
      if (back > 0) v.set(-d[0] * back, -d[1] * back, -d[2] * back).applyMatrix3(inverse).toArray(out, i * 3);
      // by distance from the middle only: armholes and straps carry arm weight too, and drawing them in opened skin
      const tight = Math.abs(x) > LAYER.tightX && y > LAYER.tightY;
      if (y > LAYER.collarY && Math.abs(x) < LAYER.neckX) continue;          // the neckline stays where it is: drawn in, it opens skin
      // below the outer's hem the inner is seen as it is: not moved, or the bottom would come through it
      if (!tight && w < LAYER.torso && y < sets.low[angleBin(x, z)] + LAYER.hemKeep) continue;
      if (!tight && !found(w < LAYER.torso ? 0 : w > 0.92 ? 1 : 2, x, y, z, d, -Math.min(inward, d[3] + LAYER.skin), LAYER.sinkNear)) continue;
      // a point already outside the outer (it would stick out past its outline) goes back under it, as far as the skin allows
      let poke = 0;
      if (!tight && y > LAYER.pokeY && d[2] > LAYER.pokeFront && !found(w < LAYER.torso ? 0 : w > 0.92 ? 1 : 2, x, y, z, d, 0, LAYER.outward)) for (let k = LAYER.step; k <= LAYER.pokeSink && !poke; k += LAYER.step) if (found(w < LAYER.torso ? 0 : w > 0.92 ? 1 : 2, x, y, z, d, -k - 1e-6, -k)) poke = k + 0.003;
      const by = Math.max(back, tight ? Math.min(LAYER.tightMax, Math.max(0, d[3] - LAYER.tightKeep)) : Math.min(Math.max(LAYER.sinkMax, poke), Math.max(0, d[3] - LAYER.sinkKeep)));
      v.set(-d[0] * by, -d[1] * by, -d[2] * by).applyMatrix3(inverse).toArray(out, i * 3);
    }
    return out;
  });
  return { tex, sink };
}
// a freshly bound inner top: its materials and shadow materials read the cover mask (empty = drawn whole)
export function prepareCover(meshes) {
  const mask = { value: emptyMask };
  for (const m of meshes) {
    m.geometry.setAttribute('podmUv', m.geometry.attributes.uv);
    m.geometry.setAttribute('podmSink', new THREE.BufferAttribute(new Float32Array(m.geometry.attributes.position.count * 3), 3));
    const depth = new THREE.MeshDepthMaterial();
    for (const material of [...[].concat(m.material), depth]) {
      const before = material.onBeforeCompile, k = material.customProgramCacheKey();
      material.onBeforeCompile = (s, r) => {
        before.call(material, s, r);
        s.uniforms.uTuckOn = tuckOn; s.uniforms.uCover = mask; s.uniforms.uGhost = { value: 0 };
        s.vertexShader = 'attribute vec2 podmUv; attribute vec3 podmSink; uniform float uTuckOn; varying vec2 vCoverUv;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vCoverUv = podmUv; transformed += podmSink * uTuckOn;');
        s.fragmentShader = 'uniform float uTuckOn, uGhost; uniform sampler2D uCover; varying vec2 vCoverUv;\n' +
          s.fragmentShader.replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n if ((uTuckOn > 0.5 && texture2D(uCover, vCoverUv).r > 0.5) != (uGhost > 0.5)) discard;');
      };
      material.customProgramCacheKey = () => `${k}-cover`;
      material.needsUpdate = true;
    }
    m.customDepthMaterial = depth;
  }
  return mask;
}
// Cloth of the inner top coming through the outer top: the outer is drawn a second time, compared in depth as if
// LAYER.lift metres nearer, but only on the pixels where the inner top is what shows (stencil). Hands and skin never carry
// that mark, so nothing is drawn over them, and the outer's own surfaces keep their order. Nothing is cut.
export function markInner(meshes) {
  const mark = (material) => { material.stencilWrite = true; material.stencilRef = 1; material.stencilFunc = THREE.AlwaysStencilFunc; material.stencilZPass = THREE.ReplaceStencilOp; return material; };
  for (const m of meshes) {
    m.renderOrder = 2;                                                  // after all else: the mark lands only where it shows
    for (const material of [].concat(m.material)) mark(material);
    // the clipped parts leave the same mark without being drawn: there too the outer wins over what comes through it
    const ghosts = [].concat(m.material).map((material) => {
      const c = mark(material.clone()), before = material.onBeforeCompile, key = material.customProgramCacheKey();
      c.onBeforeCompile = (s, r) => { before.call(material, s, r); s.uniforms.uGhost = { value: 1 }; };
      c.customProgramCacheKey = () => `${key}-ghost`;
      c.colorWrite = false; c.depthWrite = false;
      return c;
    });
    const ghost = new THREE.SkinnedMesh(m.geometry, Array.isArray(m.material) ? ghosts : ghosts[0]);
    ghost.bind(m.skeleton, m.bindMatrix);
    ghost.renderOrder = 2.5; ghost.frustumCulled = false;
    m.add(ghost);
  }
}
// the second drawing, a child of each mesh of the outer top (hidden, moved and disposed with it); returns the copies
export function prepareFront(meshes) {
  return meshes.map((m) => {
    const copies = [].concat(m.material).map((material) => {
      const c = material.clone(), before = material.onBeforeCompile, key = material.customProgramCacheKey();
      c.onBeforeCompile = (s, r) => {
        before.call(material, s, r);
        s.uniforms.uTuckOn = tuckOn; s.uniforms.uLift = { value: LAYER.lift };
        s.vertexShader = (s.vertexShader.includes('uniform float uTuckOn;') ? '' : 'uniform float uTuckOn;\n') + 'uniform float uLift;\n' +
          s.vertexShader.replace('#include <logdepthbuf_vertex>', 'vec4 podmNear = projectionMatrix * vec4(mvPosition.xy, mvPosition.z + uLift * uTuckOn, 1.0);\n gl_Position.z = podmNear.z / podmNear.w * gl_Position.w;\n#include <logdepthbuf_vertex>');
      };
      c.customProgramCacheKey = () => `${key}-front`;
      c.stencilWrite = true; c.stencilRef = 1; c.stencilFunc = THREE.EqualStencilFunc; c.stencilZPass = THREE.KeepStencilOp;
      return c;
    });
    const copy = new THREE.SkinnedMesh(m.geometry, Array.isArray(m.material) ? copies : copies[0]);
    copy.bind(m.skeleton, m.bindMatrix);
    copy.renderOrder = 3; copy.frustumCulled = false; copy.receiveShadow = true; copy.visible = false;
    m.add(copy);
    return copy;
  });
}

// Hands never carry the mark. A clipped part of the inner that lies in front of a hand (a hand at the collar) would leave
// it on hand pixels, and the second drawing of the outer would paint over the fingers: where a hand is what shows, the mark
// is taken off again before that drawing. A child of the skin mesh that draws no colour and no depth.
function keepHands(body) {
  if (body.userData.podmHands) return;
  const g = body.geometry, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
  const hand = body.skeleton.bones.map((b) => /Forearm|Hand|Index|Mid\d|Ring|Pinky|Thumb|Elbow/.test(b.name));
  const share = new Float32Array(si.count);
  for (let i = 0; i < si.count; i++) for (let j = 0; j < 4; j++) if (hand[si.getComponent(i, j)]) share[i] += sw.getComponent(i, j);
  g.setAttribute('podmHand', new THREE.BufferAttribute(share, 1));
  const material = new THREE.MeshBasicMaterial({ side: [].concat(body.material)[0].side, colorWrite: false, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4, stencilWrite: true, stencilRef: 0, stencilFunc: THREE.AlwaysStencilFunc, stencilZPass: THREE.ReplaceStencilOp });
  material.onBeforeCompile = (s) => {
    s.vertexShader = 'attribute float podmHand; varying float vHand;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vHand = podmHand;');
    s.fragmentShader = 'varying float vHand;\n' + s.fragmentShader.replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n if (vHand < 0.5) discard;');
  };
  material.customProgramCacheKey = () => 'podm-hands';
  const keep = new THREE.SkinnedMesh(g, material);
  keep.name = 'PODM_Hand_Keep';
  keep.bind(body.skeleton, body.bindMatrix);
  keep.renderOrder = 2.7;                                               // after the marks, before the outer's second drawing
  keep.frustumCulled = false;
  body.add(keep);
  body.userData.podmHands = keep;
}

// ---------- a tight top reads over the bottom ----------
// The bottom is kept up to TUCK.overlap above the top's hem so no gap opens; where it stands outside the top there, the hem
// looked sunk into the waistband. For a top with catalog "overBottom": metres, the top is drawn once more, compared in depth
// as if that much nearer, only on pixels where a bottom is what shows (stencil 2). Nothing is cut; skin and hands never
// carry that mark. The bottom's kept decorations (tuckKeep) leave no mark either: they stay over the top.
export function markBottom(meshes, item) {
  for (const m of meshes) {
    m.geometry.setAttribute('podmKeep', new THREE.BufferAttribute(Float32Array.from(keptVertices(m, restOf(m), item.tuckKeep)), 1));
    const ghosts = [].concat(m.material).map((material) => {
      const c = material.clone(), before = material.onBeforeCompile, key = material.customProgramCacheKey();
      c.onBeforeCompile = (s, r) => {
        before.call(material, s, r);
        s.vertexShader = 'attribute float podmKeep; varying float vKeep;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vKeep = podmKeep;');
        s.fragmentShader = 'varying float vKeep;\n' + s.fragmentShader.replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n if (vKeep > 0.5) discard;');
      };
      c.customProgramCacheKey = () => `${key}-below`;
      Object.assign(c, { colorWrite: false, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2, stencilWrite: true, stencilRef: 2, stencilFunc: THREE.AlwaysStencilFunc, stencilZPass: THREE.ReplaceStencilOp });
      return c;
    });
    const ghost = new THREE.SkinnedMesh(m.geometry, Array.isArray(m.material) ? ghosts : ghosts[0]);
    ghost.bind(m.skeleton, m.bindMatrix);
    ghost.renderOrder = 2.2; ghost.frustumCulled = false;             // after the tops: only where the bottom is what shows
    m.add(ghost);
  }
}
export function prepareAbove(meshes, by) {
  const uniform = { value: by };
  return meshes.map((m) => {
    const copies = [].concat(m.material).map((material) => {
      const c = material.clone(), before = material.onBeforeCompile, key = material.customProgramCacheKey();
      c.onBeforeCompile = (s, r) => {
        before.call(material, s, r);
        s.uniforms.uTuckOn = tuckOn; s.uniforms.uAbove = uniform;
        s.vertexShader = (s.vertexShader.includes('uniform float uTuckOn;') ? '' : 'uniform float uTuckOn;\n') + 'uniform float uAbove;\n' +
          s.vertexShader.replace('#include <logdepthbuf_vertex>', 'vec4 podmAbove = projectionMatrix * vec4(mvPosition.xy, mvPosition.z + uAbove * uTuckOn, 1.0);\n gl_Position.z = podmAbove.z / podmAbove.w * gl_Position.w;\n#include <logdepthbuf_vertex>');
      };
      c.customProgramCacheKey = () => `${key}-above`;
      c.stencilWrite = true; c.stencilRef = 2; c.stencilFunc = THREE.EqualStencilFunc; c.stencilZPass = THREE.KeepStencilOp;
      return c;
    });
    const copy = new THREE.SkinnedMesh(m.geometry, Array.isArray(m.material) ? copies : copies[0]);
    copy.bind(m.skeleton, m.bindMatrix);
    copy.renderOrder = 2.9; copy.frustumCulled = false; copy.receiveShadow = true; copy.visible = false; copy.userData.above = uniform;
    m.add(copy);
    return copy;
  });
}

// set the mask of the inner top for the outer top worn (null = none: drawn whole). Computed once per pair.
export function tuckInner(inner, outer, body) {
  if (body) keepHands(body);
  const cover = outer && body ? ((inner.covers ||= {})[outer.key] ||= coverMask(inner, outer, body)) : null;
  inner.mask.value = cover ? cover.tex : emptyMask;
  inner.meshes.forEach((m, i) => {
    const attr = m.geometry.attributes.podmSink;
    if (cover) attr.array.set(cover.sink[i]); else attr.array.fill(0);
    attr.needsUpdate = true;
  });
}

// A spot where a top itself dips into the skin in some frames (so the bottom showed there instead): the top is drawn a few
// millimetres further out around it, smoothly. Catalog entry "tuckPush": [{ at: [x, y, z] (rest, m), r, out (m) }].
// Render only, off with the mask; the garment file is unchanged.
export function preparePush(meshes, spots) {
  if (!spots || !spots.length) return;
  for (const m of meshes) {
    const pos = restOf(m), push = new Float32Array(pos.length / 3);
    for (const { at, r, out } of spots) for (let i = 0; i < push.length; i++) {
      const q = ((pos[i * 3] - at[0]) ** 2 + (pos[i * 3 + 1] - at[1]) ** 2 + (pos[i * 3 + 2] - at[2]) ** 2) / (r * r);
      if (q < 1) push[i] = Math.max(push[i], out * (1 - q) * (1 - q));
    }
    m.geometry.setAttribute('podmPush', new THREE.BufferAttribute(push, 1));
    for (const material of [].concat(m.material)) {
      const before = material.onBeforeCompile, key = material.customProgramCacheKey();
      material.onBeforeCompile = (s, renderer) => {
        before.call(material, s, renderer);
        s.uniforms.uPushOn = tuckOn;
        s.vertexShader = 'attribute float podmPush; uniform float uPushOn;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n transformed += normalize(normal) * (podmPush * uPushOn);');
      };
      material.customProgramCacheKey = () => `${key}-push`;
      material.needsUpdate = true;
    }
  }
}

// Zones of a top that must read over the bottom (a crop's back hem, a top's own belt): same place on screen, compared in
// depth as if that much nearer. Nothing is cut, so no skin can open. Catalog entry "tuckOver": [{ box: [min, max] (rest, m), by (m) }].
export function prepareOver(meshes, zones) {
  if (!zones) return;
  for (const m of meshes) {
    const pos = restOf(m), over = new Float32Array(pos.length / 3);
    for (const { box: [lo, hi], by } of zones) for (let i = 0; i < over.length; i++)
      if (pos[i * 3] >= lo[0] && pos[i * 3] <= hi[0] && pos[i * 3 + 1] >= lo[1] && pos[i * 3 + 1] <= hi[1] && pos[i * 3 + 2] >= lo[2] && pos[i * 3 + 2] <= hi[2]) over[i] = by;
    m.geometry.setAttribute('podmOver', new THREE.BufferAttribute(over, 1));
    for (const material of [].concat(m.material)) {
      const before = material.onBeforeCompile, key = material.customProgramCacheKey();
      material.onBeforeCompile = (s, renderer) => {
        before.call(material, s, renderer);
        s.uniforms.uOverOn = tuckOn;
        s.vertexShader = 'attribute float podmOver; uniform float uOverOn;\n' + s.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n vec4 podmFront = projectionMatrix * vec4(mvPosition.xy, mvPosition.z + podmOver * uOverOn, 1.0);\n gl_Position.z = podmFront.z / podmFront.w * gl_Position.w;');
      };
      material.customProgramCacheKey = () => `${key}-over`;
      material.needsUpdate = true;
    }
  }
}

// the kept decorations of a bottom are compared in depth `by` metres nearer (0 = as they are)
export function liftKept(piece, by) {
  for (const m of piece.meshes) {
    const attr = m.geometry.attributes.podmOver;
    if (!attr || !piece.item.tuckKeep) continue;
    const kept = (m.userData.podmKept ||= keptVertices(m, restOf(m), piece.item.tuckKeep));
    for (let i = 0; i < kept.length; i++) attr.array[i] = kept[i] ? by : 0;
    attr.needsUpdate = true;
  }
}

// under an outer top the inner's own depth zones (tuckOver) are off, or they would draw over the outer
export function setOver(piece, on) {
  for (const m of piece.meshes) {
    const attr = m.geometry.attributes.podmOver;
    if (!attr) continue;
    const full = (m.userData.podmOverFull ||= attr.array.slice());
    if (on) attr.array.set(full); else attr.array.fill(0);
    attr.needsUpdate = true;
  }
}
