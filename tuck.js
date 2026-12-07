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
// frontOnly (GSB-01 staging): the front half (z > 0) is not clipped, only the back keeps the tuck
export function tuckBottom(piece, hems, spare, frontOnly = false) {
  if (!Array.isArray(hems)) hems = hems ? [hems] : [];                  // one hem map or none, as before layers
  const cuts = hems.map(cutOf);
  const cut = cuts.length ? cuts[0].map((_, k) => Math.min(...cuts.map((c) => c[k]))) : null;
  for (const m of piece.meshes) {
    const attr = m.geometry.attributes.podmTuck, a = attr.array;
    a.fill(-1);
    { const ka = m.geometry.attributes.podmKeep;                          // frontOnly: the front half is also left unmarked, so the top is not drawn over it
      if (ka) { const base = (m.userData.podmKeepBase ||= Float32Array.from(ka.array)); ka.array.set(base); if (frontOnly) { const p0 = restOf(m); for (let i = 0; i < ka.array.length; i++) if (p0[i * 3 + 2] > 0.0) ka.array[i] = 1; } ka.needsUpdate = true; } }
    if (cut) {
      const pos = restOf(m), kept = keptVertices(m, pos, piece.item.tuckKeep), n = cut.length;
      for (let i = 0; i < a.length; i++) {
        if (kept[i]) continue;
        const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
        if (spared(x, y, z, spare)) continue;
        if (frontOnly && z > 0.0) continue;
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

// ---------- shoe tuck: a long trouser worn over a shoe hides the shoe above its hem ----------
// Boy shoes with a high collar, heel counter or pull loop stand outside the back wall of an original-hem trouser (a few cm
// above the sole up to ~19 cm). Same idea as the bottom under a top: the shoe is not drawn above the trouser's hem line.
// Per leg (rest x sign) the hem map is read from the trouser's rest (bind) shape: per direction around the leg, the lowest
// cloth of the leg opening and its distance from the leg axis, so a higher front hem and a lower back hem are both kept.
// It goes to the shoe as a small table; each pixel of the shoe compares its own rest position with it (not the corners of
// big triangles), so the cut follows the hem line exactly. Shoe cloth above the line, inside the trouser outline plus
// `reach` outside it (the heel counter stands outside the back wall), is not drawn; below the line the shoe is drawn as it is.
// The hem line follows the animation: every frame the lowest cloth of each leg opening is read in its posed shape and put
// into the frame of the foot (the shoe's own bone), so the cut moves with the shoe when the heel lifts or the ankle turns.
// Render only: no file changes. ?tuck=0 turns it off with the other tuck masks.
export const SHOE = {
  bins: 180,        // directions around a leg (2 deg)
  near: 0.30,       // m, rest height below which trouser cloth counts as the leg opening
  ring: [0.12, 0.17], // m above the lowest cloth: the slice whose box centre is the leg axis (above every hem, below the knee)
  reachBack: 0.12,  // m beyond the hem radius at the back that shoe cloth is still tucked (heel counter, pull loop)
  reachFront: 0.04,    // and at the front (any reach there cuts the tongue in front of the ankle and shows skin)
  liftFront: 0.012, // m: the same at the front (the shoe tongue fills the gap under the front of the cuff)
  lift: 0.003,      // m above the hem line, at the back, where the cut of cloth standing out of the wall starts (at the front it is 0: the cut edge is the cuff edge itself)
  pokeBack: 0.12,   // m: the same at the back of the leg (heel loops and tabs stand further out; the far side of the opening is further away there)
  innerH: 0.08,     // m above the hem line: up to here (at the front and sides) shoe cloth well inside the wall is the collar in the opening
  inner: 0.8,       // share of the trouser wall radius below which shoe cloth is inside the opening and never cut
  farOut: 0.03,     // m above the hem line: at the back, shoe cloth this high with no trouser or skin behind it (beside the cuff) is cut
  skinMargin: 0.0008, // m: the bare leg skin must be this much nearer than the cloth for the shoe to stay (the leg skin touches the cloth in places: no dots)
  poke: 0.10,       // m: the most that shoe cloth can stand in front of the trouser cloth at its pixel and still be cut (further: the far side of the opening)
  closeUp: 0.3,     // share of the screen width the feet region covers from which the depth targets are full size
  depthScale: 0.5,  // the depth targets are this share of the screen size (the cut edge is still clean at dpr 2 and up)
  bias: 0.002,      // m: shoe cloth up to this far behind the trouser cloth counts as in front (no flicker)
  backIn: 0.7,      // at the back the shoe above the hem line is drawn in to this share of the hem radius
  backRamp: 0.012,  // m above the hem line over which it goes in
  collapse: 0.07,   // m above the hem line: the shoe in reach goes on to the leg axis (so nothing can show through the cloth)
  far: 0.12,        // m above the hem line: shoe cloth in reach this high is cut outright (and drawn on the leg axis)
  axis: 0.1,        // its radius there, as a share of the hem radius
  liftBack: 0.006,  // m above the hem line where the cut starts straight at the back (the cuff edge there stays clean)
  deep: [0.02, 0.05], // m above the hem line: from the first to the second value the shoe goes in to half the hem radius (hidden inside the leg)
  inset: 0.004,     // m, shoe cloth this close inside the wall already counts as standing out of it
  smooth: 3,        // directions each side that the posed hem line is averaged over
  rows: 48, cell: 0.005, // the wall of the trouser above its hem: outer radius per direction, every 5 mm up from the hem line
  band: 0.03,       // m above the lowest cloth: the cuff band whose posed vertices give the hem line each frame
  minw: 2,          // directions each side over which the lowest posed cloth is taken (the hem edge is a polyline)
  follow: 0.08,     // m above the lowest cloth: the vertices of the leg opening that are followed in the animation
};
function legHems(piece) {
  const { bins, near, ring } = SHOE, legs = [];
  for (const side of [1, -1]) {
    const pts = [];                                                      // surface samples of the leg opening (about every 2.5 mm)
    for (const m of piece.meshes) {
      const g = m.geometry, p = restOf(m), idx = g.index ? g.index.array : null, count = idx ? idx.length : g.attributes.position.count;
      for (let t = 0; t < count; t += 3) {
        const a = idx ? idx[t] : t, b = idx ? idx[t + 1] : t + 1, c = idx ? idx[t + 2] : t + 2;
        const xs = (p[a * 3] + p[b * 3] + p[c * 3]) / 3;
        if ((xs > 0) !== (side > 0)) continue;
        if (Math.min(p[a * 3 + 1], p[b * 3 + 1], p[c * 3 + 1]) > near) continue;
        const ax = p[a * 3], ay = p[a * 3 + 1], az = p[a * 3 + 2];
        const ux = p[b * 3] - ax, uy = p[b * 3 + 1] - ay, uz = p[b * 3 + 2] - az, vx = p[c * 3] - ax, vy = p[c * 3 + 1] - ay, vz = p[c * 3 + 2] - az;
        const n = Math.min(40, Math.max(1, Math.ceil(Math.max(Math.hypot(ux, uy, uz), Math.hypot(vx, vy, vz), Math.hypot(ux - vx, uy - vy, uz - vz)) / 0.0025)));
        for (let i = 0; i <= n; i++) for (let j = 0; j <= n - i; j++) { const s = i / n, r = j / n; if (ay + uy * s + vy * r < near) pts.push(ax + ux * s + vx * r, ay + uy * s + vy * r, az + uz * s + vz * r); }
      }
    }
    if (pts.length < 300) { legs.push(null); continue; }
    let low = Infinity;
    for (let i = 1; i < pts.length; i += 3) low = Math.min(low, pts[i]);
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < pts.length; i += 3) if (pts[i + 1] >= low + ring[0] && pts[i + 1] <= low + ring[1]) { x0 = Math.min(x0, pts[i]); x1 = Math.max(x1, pts[i]); z0 = Math.min(z0, pts[i + 2]); z1 = Math.max(z1, pts[i + 2]); }
    if (!(x1 > x0)) { legs.push(null); continue; }
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, hem = new Float32Array(bins).fill(Infinity), rad = new Float32Array(bins);
    const binOf = (x, z) => Math.floor((Math.atan2(x - cx, z - cz) + Math.PI) / (2 * Math.PI) * bins) % bins;
    for (let i = 0; i < pts.length; i += 3) {
      const k = binOf(pts[i], pts[i + 2]);
      if (pts[i + 1] < hem[k]) { hem[k] = pts[i + 1]; rad[k] = Math.hypot(pts[i] - cx, pts[i + 2] - cz); }
    }
    if ([...hem].filter((h) => h !== Infinity).length < bins * 0.25) { legs.push(null); continue; }
    for (let k = 0; k < bins; k++) if (hem[k] === Infinity) {              // an empty direction takes the nearest filled ones, linear
      let a = 1, b = 1;
      while (hem[(k - a + bins) % bins] === Infinity) a++;
      while (hem[(k + b) % bins] === Infinity) b++;
      const ka = (k - a + bins) % bins, kb = (k + b) % bins, s = a / (a + b);
      hem[k] = hem[ka] * (1 - s) + hem[kb] * s; rad[k] = rad[ka] * (1 - s) + rad[kb] * s;
    }
    // outer radius of the trouser wall per direction and height above its own hem line (rows: empty ones take the row below)
    const wall = new Float32Array(bins * SHOE.rows);
    for (let i = 0; i < pts.length; i += 3) {
      const k = binOf(pts[i], pts[i + 2]), j = Math.floor((pts[i + 1] - hem[k]) / SHOE.cell);
      if (j < 0 || j >= SHOE.rows) continue;
      wall[k * SHOE.rows + j] = Math.max(wall[k * SHOE.rows + j], Math.hypot(pts[i] - cx, pts[i + 2] - cz));
    }
    for (let k = 0; k < bins; k++) for (let j = 0; j < SHOE.rows; j++) if (!wall[k * SHOE.rows + j]) {
      let a = 1, b = 1, va = 0, vb = 0;
      while (j - a >= 0 && !(va = wall[k * SHOE.rows + j - a])) a++;
      while (j + b < SHOE.rows && !(vb = wall[k * SHOE.rows + j + b])) b++;
      wall[k * SHOE.rows + j] = va && vb ? (va * b + vb * a) / (a + b) : va || vb || rad[k];
    }
    // the vertices of the leg opening, followed in the animation: mesh, vertex, direction, and the lowest of them per direction at rest
    const follow = new Int32Array(bins * 2).fill(-1), hemV = new Float32Array(bins).fill(Infinity), hemX = new Float32Array(bins), hemZ = new Float32Array(bins);   // per direction: the lowest vertex (mesh, vertex)
    piece.meshes.forEach((m, mi) => {
      const p = restOf(m);
      for (let i = 0; i < p.length; i += 3) if ((p[i] > 0) === (side > 0) && p[i + 1] < low + SHOE.follow) {
        const k = binOf(p[i], p[i + 2]);
        if (p[i + 1] < hemV[k]) { hemV[k] = p[i + 1]; hemX[k] = p[i]; hemZ[k] = p[i + 2]; follow[k * 2] = mi; follow[k * 2 + 1] = i / 3; }
      }
    });
    const mem = { mesh: [], vert: [], bin: [], x: [], z: [] };                // the cuff band: every vertex within SHOE.band of the lowest cloth
    piece.meshes.forEach((m, mi) => {
      const p = restOf(m);
      for (let i = 0; i < p.length; i += 3) if ((p[i] > 0) === (side > 0) && p[i + 1] < low + SHOE.band) { mem.mesh.push(mi); mem.vert.push(i / 3); mem.bin.push(binOf(p[i], p[i + 2])); mem.x.push(p[i]); mem.z.push(p[i + 2]); }
    });
    legs.push({ cx, cz, hem, rad, wall, follow, hemV, hemX, hemZ, mem });
  }
  // wall table (static): per leg `rows` rows of the outer radius; line table (moves with the animation): per leg hem line (r) and its radius (g)
  const wallData = new Float32Array(bins * 2 * SHOE.rows * 4).fill(1000), lineData = new Float32Array(bins * 2 * 4).fill(1000);
  const centre = new THREE.Vector4(0, 0, 0, 0);
  legs.forEach((leg, row) => {
    if (!leg) return;
    for (let k = 0; k < bins; k++) {
      for (let j = 0; j < SHOE.rows; j++) wallData[((row * SHOE.rows + j) * bins + k) * 4] = leg.wall[k * SHOE.rows + j];
      lineData[(row * bins + k) * 4] = leg.hem[k]; lineData[(row * bins + k) * 4 + 1] = leg.rad[k];
    }
    if (row === 0) { centre.x = leg.cx; centre.y = leg.cz; } else { centre.z = leg.cx; centre.w = leg.cz; }
  });
  const table = (data, rows) => { const t = new THREE.DataTexture(data, bins, rows, THREE.RGBAFormat, THREE.FloatType); t.magFilter = t.minFilter = THREE.NearestFilter; t.needsUpdate = true; return t; };
  return { wallTex: table(wallData, 2 * SHOE.rows), lineTex: table(lineData, 2), lineData, centre, legs, dispose() { this.wallTex.dispose(); this.lineTex.dispose(); } };
}
const SHOE_GLSL_V = `
attribute vec3 podmRest;
`;
const SHOE_GLSL_F = `
uniform float uTuckOn, uShoeOn; uniform sampler2D uShoeWall, uShoeLine; uniform vec4 uLegC; uniform vec4 uShoeP;
float podmWall(float k, float j, float row) { return texture2D(uShoeWall, vec2((k + 0.5) / ${SHOE.bins}.0, (row * ${SHOE.rows}.0 + j + 0.5) / ${2 * SHOE.rows}.0)).r; }
vec2 podmLine(float k, float row) { return texture2D(uShoeLine, vec2((k + 0.5) / ${SHOE.bins}.0, (row + 0.5) / 2.0)).rg; }
struct PodmHem { float row, k0, k1, s, ang, back, hem, hr, r; vec2 d; };
bool podmHem(vec3 rest, out PodmHem H) {
  H.row = rest.x > 0.0 ? 0.0 : 1.0;
  vec2 c = H.row < 0.5 ? uLegC.xy : uLegC.zw; H.d = rest.xz - c; H.r = length(H.d);
  if (H.r < 0.0001) return false;
  H.ang = atan(H.d.x, H.d.y); float f = (H.ang + 3.14159265) / 6.2831853 * ${SHOE.bins}.0 - 0.5, fl = floor(f); H.s = f - fl;
  H.k0 = mod(fl + ${SHOE.bins}.0, ${SHOE.bins}.0); H.k1 = mod(H.k0 + 1.0, ${SHOE.bins}.0);
  vec2 hr = mix(podmLine(H.k0, H.row), podmLine(H.k1, H.row), H.s); H.hem = hr.x; H.hr = hr.y;
  H.back = smoothstep(0.35, 0.85, -cos(H.ang));
  return true;
}
float podmReach(PodmHem H) { return mix(uShoeP.y, uShoeP.x, H.back); }
uniform sampler2D uTrDepth, uBdDepth; uniform vec2 uTrRes, uTrCam, uTrTex;
varying vec3 vRest;
float podmLin(float z) { return uTrCam.x * uTrCam.y / (uTrCam.y - z * (uTrCam.y - uTrCam.x)); }
// shoe cloth above the hem line, inside the leg + reach, that is in front of the trouser cloth seen at its pixel is not drawn:
// where there is no trouser cloth at the pixel (below the cuff, beside the leg) the shoe stays; the edge is the cuff itself
bool podmShoeCut() {
#ifdef PODM_NODEPTH
  return false;
#else
  if (uTuckOn < 0.5 || uShoeOn < 0.5) return false;
  PodmHem H; if (!podmHem(vRest, H)) return false;
  if (vRest.y <= H.hem + uShoeP.z) return false;
  if (H.r > H.hr + podmReach(H)) return false;
  vec2 tuv = gl_FragCoord.xy / uTrRes;
  float zt = texture2D(uTrDepth, tuv).r, zb = texture2D(uBdDepth, tuv).r;
  if (zt > 0.99999) {                                                      // no cloth at this pixel: at the back of the leg, high above the hem, shoe cloth standing out beside/behind the cuff (heel loop, counter) is cut too
    return zb > 0.99999 && H.back > 0.5 && vRest.y > H.hem + ${SHOE.farOut};
  }
  if (podmLin(zt) - podmLin(zb) > ${SHOE.skinMargin}) return false;       // bare leg skin is clearly nearer than the cloth (the shoe fills the gap)
  if (texture2D(uTrDepth, tuv + vec2(uTrTex.x, 0.0)).r > 0.99999 || texture2D(uTrDepth, tuv - vec2(uTrTex.x, 0.0)).r > 0.99999 ||
      texture2D(uTrDepth, tuv + vec2(0.0, uTrTex.y)).r > 0.99999 || texture2D(uTrDepth, tuv - vec2(0.0, uTrTex.y)).r > 0.99999) return false;   // the rim of the cloth (one depth texel in): the cut stays inside the cuff edge
  float d = podmLin(zt) - podmLin(gl_FragCoord.z);                         // how far the shoe pixel is in front of the cloth
  return d > -${SHOE.bias} && d < mix(${SHOE.poke}, ${SHOE.pokeBack}, smoothstep(0.3, 0.8, H.back));
#endif
}`;
// a freshly bound boy shoe: its materials (and shadow materials) read the hem table of the trouser worn with it
export function prepareShoe(meshes) {
  const u = { uShoeOn: { value: 0 }, uShoeWall: { value: null }, uShoeLine: { value: null }, uLegC: { value: new THREE.Vector4() }, uShoeP: { value: new THREE.Vector4() } };
  const done = new Set();                                                // the two shoes may share one material: patched once
  for (const m of meshes) {
    const rest = restOf(m);
    m.geometry.setAttribute('podmRest', new THREE.BufferAttribute(rest, 3));
    // which leg the mesh is (rest x) and its main bone (the foot): the hem line is followed in that bone's frame
    let sx = 0; for (let i = 0; i < rest.length; i += 3) sx += rest[i];
    const si = m.geometry.attributes.skinIndex, sw = m.geometry.attributes.skinWeight, load = new Float32Array(m.skeleton.bones.length);
    for (let i = 0; i < si.count; i++) for (let j = 0; j < 4; j++) load[si.getComponent(i, j)] += sw.getComponent(i, j);
    m.userData.podmLeg = sx > 0 ? 0 : 1; m.userData.podmFoot = load.indexOf(Math.max(...load));
    const depth = new THREE.MeshDepthMaterial();
    for (const material of [...[].concat(m.material), depth]) {
      if (done.has(material)) continue;
      done.add(material);
      const before = material.onBeforeCompile, key = material.customProgramCacheKey();
      material.onBeforeCompile = (s, r) => {
        before.call(material, s, r);
        Object.assign(s.uniforms, u, depthU); s.uniforms.uTuckOn = tuckOn;
        s.vertexShader = SHOE_GLSL_V + '\nvarying vec3 vRest;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vRest = podmRest;');
        s.fragmentShader = (material.isMeshDepthMaterial ? '#define PODM_NODEPTH\n' : '') + SHOE_GLSL_F + '\n' + s.fragmentShader.replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n if (podmShoeCut()) discard;');
      };
      material.customProgramCacheKey = () => `${key}-shoetuck`;
      material.needsUpdate = true;
    }
    m.customDepthMaterial = depth;
  }
  return u;
}
// the trouser (A) and the trouser with the body skin (B) as the camera sees them, drawn into depth textures right before each frame:
// the shoe is cut only where the nearest cloth-or-skin at its pixel is the trouser (a shoe pixel in front of bare leg skin stays: it fills the gap)
const depthU = { uTrDepth: { value: null }, uBdDepth: { value: null }, uTrRes: { value: new THREE.Vector2(1, 1) }, uTrTex: { value: new THREE.Vector2(1, 1) }, uTrCam: { value: new THREE.Vector2(0.02, 20) } };
const depthRef = { meshes: null, skin: [], shoes: null, rtA: null, rtB: null, busy: false, ms: 0, frames: 0, off: false };
const _box = new THREE.Box3(), _v = new THREE.Vector3(), _bp = new THREE.Vector3();
// on screen = every parent up to the scene is visible (a taken-off or hidden piece, or the other body type, costs nothing)
function onScreen(o, scene) { for (; o; o = o.parent) { if (!o.visible) return false; if (o === scene) return true; } return false; }
export function installShoeDepth(renderer) {
  const orig = renderer.render.bind(renderer), size = new THREE.Vector2(), rsz = new THREE.Vector2();
  const target = (key) => {
    let rt = depthRef[key];
    if (!rt || rt.width !== rsz.x || rt.height !== rsz.y) {
      if (rt) { rt.depthTexture.dispose(); rt.dispose(); }
      rt = depthRef[key] = new THREE.WebGLRenderTarget(rsz.x, rsz.y);
      rt.depthTexture = new THREE.DepthTexture(rsz.x, rsz.y); rt.depthTexture.type = THREE.UnsignedIntType;
      rt.depthTexture.minFilter = rt.depthTexture.magFilter = THREE.NearestFilter;
    }
    return rt;
  };
  // the feet region on screen (both feet, 30 cm around the foot bones, a little more above), in pixels of the depth target
  const feet = (camera) => {
    _box.makeEmpty();
    for (const m of depthRef.shoes.meshes) {
      const bone = m.skeleton.bones[m.userData.podmFoot]; if (!bone) return null;
      bone.getWorldPosition(_bp);
      _box.expandByPoint(_v.set(_bp.x - 0.3, _bp.y - 0.12, _bp.z - 0.3)); _box.expandByPoint(_v.set(_bp.x + 0.3, _bp.y + 0.32, _bp.z + 0.3));
    }
    camera.updateMatrixWorld(); camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    let x0 = 1, x1 = -1, y0 = 1, y1 = -1;
    for (let i = 0; i < 8; i++) {
      _v.set(i & 1 ? _box.max.x : _box.min.x, i & 2 ? _box.max.y : _box.min.y, i & 4 ? _box.max.z : _box.min.z).applyMatrix4(camera.matrixWorldInverse);
      if (_v.z > -camera.near) return null;                                // a corner behind the camera: no clipping region, use the whole target
      _v.applyMatrix4(camera.projectionMatrix);
      x0 = Math.min(x0, _v.x); x1 = Math.max(x1, _v.x); y0 = Math.min(y0, _v.y); y1 = Math.max(y1, _v.y);
    }
    x0 = Math.max(-1, x0); y0 = Math.max(-1, y0); x1 = Math.min(1, x1); y1 = Math.min(1, y1);
    if (x1 <= x0 || y1 <= y0) return 'none';
    return [x0, y0, x1, y1];
  };
  const pixels = (r) => {                                                    // the region in pixels of the depth target
    const W = rsz.x, H = rsz.y, px = 4;
    const L = Math.max(0, Math.floor((r[0] * 0.5 + 0.5) * W) - px), B = Math.max(0, Math.floor((r[1] * 0.5 + 0.5) * H) - px);
    return [L, B, Math.min(W, Math.ceil((r[2] * 0.5 + 0.5) * W) + px) - L, Math.min(H, Math.ceil((r[3] * 0.5 + 0.5) * H) + px) - B];
  };
  renderer.render = (scene, camera) => {
    const sh = depthRef.shoes, run = !depthRef.off && !depthRef.busy && depthRef.meshes && sh && sh.shoeU && sh.shoeU.uShoeOn.value > 0.5 && tuckOn.value > 0.5 &&
      !renderer.getRenderTarget() && onScreen(sh.meshes[0], scene) && depthRef.meshes.some((m) => onScreen(m, scene));
    if (run) {
      depthRef.busy = true;
      const t0 = performance.now();
      try {
        renderer.getDrawingBufferSize(size);
        const ndc = feet(camera);
        const sc = ndc && ndc !== 'none' && (ndc[2] - ndc[0]) * 0.5 > SHOE.closeUp ? 1 : SHOE.depthScale;   // the feet fill the screen: a full-size target keeps the edge clean
        rsz.set(Math.max(1, Math.round(size.x * sc)), Math.max(1, Math.round(size.y * sc)));
        const reg = ndc && ndc !== 'none' ? pixels(ndc) : ndc;
        const bg = scene.background, auto = renderer.shadowMap.autoUpdate;
        scene.background = null; renderer.shadowMap.autoUpdate = false;
        [['rtA', depthRef.meshes], ['rtB', depthRef.meshes.concat(depthRef.skin)]].forEach(([key, list]) => {
          const rt = target(key);
          if (reg === 'none') { rt.scissorTest = false; renderer.setRenderTarget(rt); renderer.clear(); renderer.setRenderTarget(null); return; }
          const keep = new Set(list), hid = [];
          scene.traverse((o) => { if ((o.isMesh || o.isPoints || o.isLine || o.isSprite) && !keep.has(o) && o.visible) { o.visible = false; hid.push(o); } });
          rt.scissorTest = false; renderer.setRenderTarget(rt); renderer.clear();      // whole target cleared (cheap at half size), then only the feet region drawn
          if (reg) { rt.scissor.set(reg[0], reg[1], reg[2], reg[3]); rt.scissorTest = true; renderer.setRenderTarget(rt); }
          orig(scene, camera); renderer.setRenderTarget(null);
          for (const o of hid) o.visible = true;
        });
        scene.background = bg; renderer.shadowMap.autoUpdate = auto;
        depthU.uTrDepth.value = depthRef.rtA.depthTexture; depthU.uBdDepth.value = depthRef.rtB.depthTexture;
        depthU.uTrRes.value.copy(size); depthU.uTrTex.value.set(1 / rsz.x, 1 / rsz.y); depthU.uTrCam.value.set(camera.near, camera.far);
      } finally { depthRef.busy = false; }
      depthRef.ms += performance.now() - t0; depthRef.frames++;
    } else if (depthU.uTrDepth.value && !depthRef.busy) { depthU.uTrDepth.value = depthU.uBdDepth.value = null; }
    return orig(scene, camera);
  };
}
export const shoeDepthStats = depthRef;
// set the hem table of the shoe piece for the worn bottom (null: the shoe is drawn whole)
export function tuckShoes(shoes, bottom, skin) {
  const u = shoes.shoeU;
  if (!u) return;
  if (!bottom) { u.uShoeOn.value = 0; depthRef.meshes = null; depthRef.shoes = null; return; }
  const h = (bottom.shoeHem ||= legHems(bottom));
  u.uShoeWall.value = h.wallTex; u.uShoeLine.value = h.lineTex; u.uLegC.value.copy(h.centre);
  const o = typeof bottom.item.shoeTuck === 'object' ? bottom.item.shoeTuck : {};            // catalog "shoeTuck": true, or { lift, inset, reachBack, reachFront } for a trouser whose hem needs other values
  u.uShoeP.value.set(o.reachBack ?? SHOE.reachBack, o.reachFront ?? SHOE.reachFront, o.lift ?? SHOE.lift, o.inset ?? SHOE.inset);
  u.uShoeOn.value = h.legs.some(Boolean) ? 1 : 0;
  depthRef.meshes = u.uShoeOn.value ? bottom.meshes : null; depthRef.shoes = shoes;
  depthRef.skin = skin || [];
  followShoes(shoes, bottom);
}
// every frame (after the pose): the hem line of each leg opening in its posed shape, seen from the shoe's foot bone
const _skin = new THREE.Matrix4(), _inv = new THREE.Matrix4(), _p = new THREE.Vector3();
export function followShoes(shoes, bottom) {
  const u = shoes.shoeU, h = bottom && bottom.shoeHem;
  if (!u || !h || !u.uShoeOn.value) return;
  const { bins } = SHOE;
  for (const m of bottom.meshes) m.skeleton.update();
  let moved = false;
  h.legs.forEach((leg, row) => {
    const sm = shoes.meshes.find((m) => m.userData.podmLeg === row);
    if (!leg || !sm) return;
    sm.skeleton.update();
    _skin.fromArray(sm.skeleton.boneMatrices, sm.userData.podmFoot * 16).premultiply(sm.bindMatrixInverse).premultiply(sm.matrixWorld);   // rest -> posed, rigid with the foot
    _inv.copy(_skin).invert();
    // posed height (in the frame of the foot) of every cuff-band vertex; the hem line of a direction = the lowest of them within +-SHOE.minw directions
    const M = leg.mem, n = M.vert.length, low = new Float32Array(bins).fill(Infinity); let dx = 0, dz = 0;
    for (let i = 0; i < n; i++) {
      const tm = bottom.meshes[M.mesh[i]];
      tm.applyBoneTransform(M.vert[i], _p.fromBufferAttribute(tm.geometry.attributes.position, M.vert[i])).applyMatrix4(tm.matrixWorld).applyMatrix4(_inv);
      if (_p.y < low[M.bin[i]]) low[M.bin[i]] = _p.y;
      dx += _p.x - M.x[i]; dz += _p.z - M.z[i];
    }
    if (!n) return;
    const raw = new Float32Array(bins).fill(Infinity), W = SHOE.minw;
    for (let k = 0; k < bins; k++) for (let j = -W; j <= W; j++) raw[k] = Math.min(raw[k], low[(k + j + bins) % bins]);
    for (let k = 0; k < bins; k++) if (raw[k] === Infinity) {              // a direction with no cloth near takes the nearest filled ones, linear
      let a = 1, b = 1;
      while (raw[(k - a + bins) % bins] === Infinity && a < bins) a++;
      while (raw[(k + b) % bins] === Infinity && b < bins) b++;
      raw[k] = (raw[(k - a + bins) % bins] * b + raw[(k + b) % bins] * a) / (a + b);
    }
    const cx = leg.cx + dx / n, cz = leg.cz + dz / n;                      // the leg opening moves sideways against the foot (ankle bends): the cut circle moves with it
    if (row === 0) { u.uLegC.value.x = cx; u.uLegC.value.y = cz; } else { u.uLegC.value.z = cx; u.uLegC.value.w = cz; }
    const sm_ = SHOE.smooth;
    for (let k = 0; k < bins; k++) { let sum = 0; for (let j = -sm_; j <= sm_; j++) sum += raw[(k + j + bins) % bins]; h.lineData[(row * bins + k) * 4] = sum / (2 * sm_ + 1); }
    moved = true;
  });
  if (moved) h.lineTex.needsUpdate = true;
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
  // Only the triangles that touch a hand-weighted vertex can show a pixel with vHand >= 0.5 (the value is interpolated between the three
  // corners, so a triangle whose corners are all below 0.5 never reaches 0.5): the second drawing uses its own index with only those
  // triangles (the same vertex buffers; 40% of the skin for the girl, 30% for the boy). hideZones() calls keep.userData.refresh() when the
  // body's own index changes, so what an outfit hides is still left out. The picture is the same as drawing all of it.
  const kg = new THREE.BufferGeometry();
  for (const k of Object.keys(g.attributes)) kg.setAttribute(k, g.attributes[k]);
  kg.setIndex(new THREE.BufferAttribute(new g.index.array.constructor(g.index.array.length), 1));
  const refresh = () => {
    const src = g.index.array, out = kg.index.array, n = Math.min(src.length, (g.drawRange.start || 0) + (isFinite(g.drawRange.count) ? g.drawRange.count : src.length));
    let m = 0;
    for (let i = g.drawRange.start || 0; i < n; i += 3) {
      const a = src[i], b = src[i + 1], c = src[i + 2];
      if (share[a] >= 0.5 || share[b] >= 0.5 || share[c] >= 0.5) { out[m++] = a; out[m++] = b; out[m++] = c; }
    }
    kg.index.needsUpdate = true; kg.setDrawRange(0, m);
  };
  const keep = new THREE.SkinnedMesh(kg, material);
  keep.userData.refresh = refresh; refresh();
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
