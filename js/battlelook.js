// The look of a space battle close to: the light (one hard sun from where the Sun really is, its shadows, the glow of the
// world below), the fine detail of a hull seen from beside it, the drive flames, and ships breaking into pieces of their
// own hull. render.js owns the scene and calls in here; nothing in this file touches the rules of the game.
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { S } from './state.js';
import { preset } from './gfx.js';
import { LEN_M } from './data.js';
import { mergeGeometries } from '../vendor/three/utils/BufferGeometryUtils.js';
const { Fn, float, vec2, vec3, attribute, positionGeometry, normalGeometry, normalView, positionViewDirection, uniform, fwidth, smoothstep, mix, dot, abs, floor, fract, max, min, clamp, select, hash,
  materialColor, materialRoughness, materialMetalness, mx_noise_float, varying } = TSL;
const TAU = Math.PI * 2, clampN = (v, a, b) => Math.max(a, Math.min(b, v));

// ---------------------------------------------------------------- the light
// The battle is on the plane of the planets, so sunlight runs along it: a ship is lit down one side and black on the other.
// From high above that would leave every deck dark, so the sun is raised as the camera rises and lowered as it comes down.
let R = null, rig = null, envT = null;
const SHADOW_PX = 2048;
export function initLight(scene, renderer, base) { // base: the map's own lamps { amb, key, fill, rim, sun }
  R = renderer; rig = { scene, ...base, keep: [base.amb, base.key, base.fill, base.rim, base.sun].map(l => l.intensity), on: null };
  const sun = rig.hard = new THREE.DirectionalLight(0xfff3e2, 0); scene.add(sun); scene.add(sun.target);
  sun.shadow.mapSize.set(SHADOW_PX, SHADOW_PX); sun.shadow.bias = -.0006; sun.shadow.radius = 1.6;
  rig.torch = new THREE.PointLight(0xa8ccff, 0, 0, 2); scene.add(rig.torch); // the flown ship's drive, on her own stern
  applyLook();
}
export function applyLook() { // after the graphics preset changes
  if (!rig) return; const sh = !!preset().post; R.shadowMap.enabled = sh; R.shadowMap.type = THREE.PCFShadowMap; rig.hard.castShadow = sh;
}
// what a metal hull mirrors: a black sky, a faint band of stars, a little more light on the sunward side
function envMap() {
  if (envT) return envT; const c = document.createElement('canvas'); c.width = 128; c.height = 64; const g = c.getContext('2d');
  g.fillStyle = '#05070b'; g.fillRect(0, 0, 128, 64); const b = g.createLinearGradient(0, 18, 0, 46); b.addColorStop(0, 'rgba(70,84,110,0)'); b.addColorStop(.5, 'rgba(84,98,124,.55)'); b.addColorStop(1, 'rgba(70,84,110,0)'); g.fillStyle = b; g.fillRect(0, 0, 128, 64);
  envT = new THREE.CanvasTexture(c); envT.mapping = THREE.EquirectangularReflectionMapping; envT.colorSpace = THREE.SRGBColorSpace; return envT;
}
// once a frame. on: a battle is on screen; sun: the Sun in view coordinates; up: how high the camera stands (0 level, 1 overhead);
// focus: the middle of the shadowed ground, reach: how far round it shadows fall
const _d = new THREE.Vector3();
let shade = 0, shadeT = 0; const LIT = new THREE.Color(0xfff3e2), DARK = new THREE.Color(0x9db8e6);
export function light(on, sun, up, focus, reach, hemi, dark = 0) { // dark: how deep in a world's shadow the focus is
  if (!rig) return; const { amb, key, fill, rim, hard, keep } = rig;
  if (rig.on !== on) { rig.on = on; shade = dark; [amb, key, fill, rim, rig.sun].forEach((l, i) => { l.intensity = keep[i] * (on ? [.14, 0, .1, .1, 0][i] : 1); }); hard.intensity = on ? 6.5 : 0; hard.visible = on;
    rig.scene.environment = on && preset().post ? envMap() : null; rig.scene.environmentIntensity = .8; }
  if (!on) { rig.torch.intensity = 0; return; }
  { const now = performance.now(), dt = Math.min(.5, (now - shadeT) / 1000); shadeT = now; shade += (dark - shade) * (1 - Math.exp(-2.5 * dt)); } hard.intensity = 6.5 * (1 - .95 * shade); hard.color.copy(LIT).lerp(DARK, shade); // behind a world there is only starlight, and what the guns and drives give
  hemi.intensity *= 1.7 * (1 - .7 * shade); // the world's own light, up from below, matters more with the lamps out
  _d.set(sun.x - focus.x, 0, sun.z - focus.z).normalize(); _d.y = .3 + .75 * clampN(up, 0, 1); _d.normalize();
  hard.target.position.copy(focus); hard.position.copy(focus).addScaledVector(_d, reach * 3);
  const c = hard.shadow.camera; if (Math.abs(c.right / reach - 1) > .02) { c.left = c.bottom = -reach; c.right = c.top = reach; c.near = reach * .4; c.far = reach * 6; c.updateProjectionMatrix(); hard.shadow.normalBias = reach * 2 / SHADOW_PX * 1.4; }
}
export function torchLight(x, y, z, vr, k) { if (rig) { rig.torch.position.set(x, y, z); rig.torch.intensity = k * vr * vr * .16; } }

// ---------------------------------------------------------------- a hull from beside it
// The painted maps are a few hundred plates over the whole ship: from the fleet view that is plenty, from her quarter it is
// a blur. This adds plates of a fixed real size, their seams, grime dragged aft, and paint worn to metal at the edges, and
// fades each away before it gets finer than a pixel.
export const fine = () => !!preset().post;
const detailOf = (type, wearK) => {
  const N = clampN((LEN_M[type] || 600) / 26, 34, 150);
  return Fn(() => {
    const p = positionGeometry, n = abs(normalGeometry), q0 = select(n.y.greaterThan(.6), vec2(p.x, p.z), select(n.z.greaterThan(n.x), vec2(p.x, p.y), vec2(p.z, p.y)));
    const tier = (k, sq) => { const q = q0.mul(vec2(k, k * sq)).toVar(), row = floor(q.y), u = q.x.add(hash(row.add(311)).mul(7)).toVar(), id = floor(u).add(row.mul(57)), fu = fract(u), fv = fract(q.y);
      const w = max(fwidth(q.x), fwidth(q.y)).toVar(), ex = min(fu, fu.oneMinus()), ey = min(fv, fv.oneMinus()), e = min(ex, ey.mul(1 / sq * 1.6)), show = smoothstep(.22, .55, w).oneMinus();
      return { tone: hash(id.add(9001)).sub(.5), seam: smoothstep(w.mul(.6).add(.012), w.mul(1.8).add(.05), e).oneMinus().mul(show), edge: smoothstep(.03, .2, e).oneMinus().mul(show), show }; };
    const A = tier(N, 1.7), C = tier(N * 3.3, 1.3);
    const grime = mx_noise_float(vec3(p.x.mul(5), p.y.mul(38), p.z.mul(38))).mul(.5).add(.5), chip = mx_noise_float(p.mul(N * 2.2)).mul(.5).add(.5), blot = mx_noise_float(p.mul(9)).mul(.5).add(.5);
    const worn = smoothstep(.56, .74, chip.add(blot.mul(.25)).sub(.12)).mul(A.edge).mul(wearK);
    const shade = float(1).add(A.tone.mul(.3).mul(A.show)).add(C.tone.mul(.16).mul(C.show)).mul(mix(float(.62), float(1.08), smoothstep(.25, .72, grime))).mul(A.seam.mul(.62).oneMinus()).mul(C.seam.mul(.34).oneMinus());
    return vec3(shade, worn, A.tone.mul(A.show));
  })();
};
export function hullMat(o, type, wearK = 1) {
  if (!fine()) return new THREE.MeshStandardMaterial(o);
  const m = new THREE.MeshStandardNodeMaterial(o), d = detailOf(type, wearK).toVar();
  m.colorNode = mix(materialColor.mul(d.x), vec3(.46, .45, .43).mul(d.x), d.y); m.roughnessNode = clamp(materialRoughness.add(d.z.mul(.28)).sub(d.y.mul(.2)), .18, 1); m.metalnessNode = mix(materialMetalness, float(.85), d.y);
  return m;
}
// small fittings standing on the skin: hatches, pipe runs, vents, masts. Low and flat, so a hull stays a hull
const FIT = new WeakMap();
export function fittingsOf(H, type) {
  let g = FIT.get(H.geo); if (g !== undefined) return g; FIT.set(H.geo, null); if (!fine()) return null;
  const P = H.geo.attributes.position.array, len = LEN_M[type] || 600, n = Math.round(clampN(len / 9, 60, 420)), u = clampN(9 / len, .0016, .011), T = [], cum = []; let sum = 0;
  for (const gr of H.geo.groups) if (gr.materialIndex === 0 || gr.materialIndex === 4) for (let i = gr.start; i < gr.start + gr.count; i += 3) {
    const a = new THREE.Vector3().fromArray(P, i * 3), b = new THREE.Vector3().fromArray(P, i * 3 + 3), c = new THREE.Vector3().fromArray(P, i * 3 + 6), nn = b.clone().sub(a).cross(c.clone().sub(a)), ar = nn.length() / 2; if (ar < 1e-6) continue; nn.normalize();
    if (Math.abs(nn.x) > .75) continue; sum += ar; T.push({ a, b, c, n: nn }); cum.push(sum); }
  if (!T.length) return null; let sd = 7; for (const ch of type) sd = (sd * 31 + ch.charCodeAt(0)) >>> 0; const rnd = () => { sd = (sd * 1664525 + 1013904223) >>> 0; return sd / 4294967296; };
  const out = [], X = new THREE.Vector3(1, 0, 0), M = new THREE.Matrix4(), t = new THREE.Vector3(), s2 = new THREE.Vector3();
  for (let i = 0; i < n; i++) { const r = rnd() * sum; let lo = 0, hi = cum.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] < r) lo = m + 1; else hi = m; } const f = T[lo]; let e = rnd(), w = rnd(); if (e + w > 1) { e = 1 - e; w = 1 - w; }
    const at = f.a.clone().addScaledVector(s2.copy(f.b).sub(f.a), e).addScaledVector(t.copy(f.c).sub(f.a), w), k = rnd(); t.copy(X).addScaledVector(f.n, -f.n.x).normalize(); const side = new THREE.Vector3().crossVectors(t, f.n); M.makeBasis(t, f.n, side).setPosition(at);
    const add = (l, h, d, x = 0, z = 0) => { const b = new THREE.BoxGeometry(l * u, h * u, d * u).toNonIndexed(); b.translate(x * u, h * u * .4, z * u); b.applyMatrix4(M); b.deleteAttribute('uv'); out.push(b); };
    if (k < .34) add(2 + rnd() * 2, .5, 2 + rnd() * 2); // hatch
    else if (k < .62) { const l = 8 + rnd() * 16; add(l, .5, .45); if (rnd() < .6) add(l * .8, .5, .45, 0, 1); } // pipes, running fore and aft
    else if (k < .84) for (let j = 0; j < 4; j++) add(.5, .7, 2.6, j * 1.1 - 1.6); // vent
    else if (f.n.y > .5) add(.35, 3.5 + rnd() * 4, .35); // mast
  }
  g = mergeGeometries(out); g.computeVertexNormals(); FIT.set(H.geo, g); return g;
}
let fitM = null; export const fitMat = () => fitM || (fitM = new THREE.MeshStandardMaterial({ color: 0x55565a, metalness: .55, roughness: .55, flatShading: true }));

// ---------------------------------------------------------------- drive flames
// A flame is a solid of revolution, brightest where the eye looks through most of it, so it reads from any side: from abeam a
// long blade, from astern a disc of light. One instanced mesh for the blue sheath and the white core of every ship.
let flameM = null, fn = 0; const FCAP = 2400, _m = new THREE.Matrix4();
export function initFlames(scene) {
  const prof = [[0, .5], [.03, .74], [.09, .95], [.18, 1], [.32, .88], [.5, .66], [.7, .4], [.86, .2], [1, .02]].map(([x, r]) => new THREE.Vector2(r, x));
  const g = new THREE.LatheGeometry(prof, 14); g.rotateZ(Math.PI / 2); // its length runs astern, along -x
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.FrontSide, toneMapped: true });
  const along = varying(positionGeometry.x.negate()), face = abs(dot(normalView, positionViewDirection)), a = along.oneMinus().clamp(0, 1);
  m.colorNode = vec3(1).mul(smoothstep(.05, .95, face)).mul(a.mul(a).mul(a).mul(1.5).add(a.mul(.3))).mul(smoothstep(0, .02, along).mul(.6).add(.4));
  flameM = new THREE.InstancedMesh(g, m, FCAP); flameM.instanceMatrix.setUsage(THREE.DynamicDrawUsage); flameM.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(FCAP * 3), 3); flameM.instanceColor.setUsage(THREE.DynamicDrawUsage);
  flameM.frustumCulled = false; flameM.renderOrder = 10; flameM.count = 0; scene.add(flameM);
}
export function flame(x, h, y, a, L, W, r, g, b) { // x, y: the nozzle in view coordinates; a: the ship's heading
  if (fn >= FCAP) return; const i = fn++; _m.makeRotationY(-a); _m.scale(_d.set(L, W, W)); _m.setPosition(x, h, y); _m.toArray(flameM.instanceMatrix.array, i * 16); const C = flameM.instanceColor.array; C[i * 3] = r; C[i * 3 + 1] = g; C[i * 3 + 2] = b;
}
export function endFlames() { if (!flameM) return; flameM.count = fn; flameM.visible = fn > 0; flameM.instanceMatrix.needsUpdate = true; flameM.instanceColor.needsUpdate = true; fn = 0; }

// ---------------------------------------------------------------- breaking up
// A hull is cut across at two or three slanting planes. Each piece keeps her own plating, is closed with a raw, glowing
// section where she tore, and carries off with its own turn. Pieces are worked out once per hull shape.
const CUTS = new WeakMap();
function pieces(geo) {
  let P = CUTS.get(geo); if (P) return P; geo.computeBoundingBox(); const bb = geo.boundingBox, x0 = bb.min.x, W = bb.max.x - x0;
  const planes = [[.27, .35, -.2], [.55, -.3, .25], [.79, .2, .3]].map(([f, tz, ty]) => ({ c: x0 + W * f, tz, ty })), side = (pl, v) => v[0] - pl.c - v[2] * pl.tz - v[1] * pl.ty;
  const pos = geo.attributes.position.array, uv = geo.attributes.uv.array, nP = planes.length + 1, out = Array.from({ length: nP }, () => new Map()), caps = Array.from({ length: nP }, () => []);
  const clip = (poly, pl, keep) => { const r = [], cut = []; for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length], da = side(pl, a) * keep, db = side(pl, b) * keep; if (da >= 0) r.push(a); if ((da >= 0) !== (db >= 0)) { const t = da / (da - db), v = a.map((q, k) => q + (b[k] - q) * t); r.push(v); cut.push(v); } } return [r, cut]; };
  for (const gr of geo.groups) for (let i = gr.start; i < gr.start + gr.count; i += 3) { const tri = [0, 1, 2].map(k => [pos[(i + k) * 3], pos[(i + k) * 3 + 1], pos[(i + k) * 3 + 2], uv[(i + k) * 2], uv[(i + k) * 2 + 1]]);
    for (let p = 0; p < nP; p++) { let poly = tri; const cs = []; if (p > 0) { const [r, c] = clip(poly, planes[p - 1], 1); poly = r; if (c.length === 2) cs.push([c, planes[p - 1]]); } if (p < nP - 1 && poly.length) { const [r, c] = clip(poly, planes[p], -1); poly = r; if (c.length === 2) cs.push([c, planes[p]]); }
      if (poly.length < 3) continue; let L = out[p].get(gr.materialIndex); if (!L) out[p].set(gr.materialIndex, L = []); for (let k = 1; k < poly.length - 1; k++) L.push(poly[0], poly[k], poly[k + 1]);
      if (gr.materialIndex === 0 || gr.materialIndex === 4) for (const [c, pl] of cs) { const o = [pl.c, 0, 0, 0, 0]; caps[p].push(o, c[0], c[1]); } } }
  P = out.map((mats, p) => { const ps = [], us = [], g = new THREE.BufferGeometry(); let st = 0; const put = (L, mi) => { for (const v of L) { ps.push(v[0], v[1], v[2]); us.push(v[3], v[4]); } g.addGroup(st, L.length, mi); st += L.length; };
    for (const [mi, L] of mats) put(L, mi); if (caps[p].length) put(caps[p], 8); if (!st) return null; g.setAttribute('position', new THREE.Float32BufferAttribute(ps, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(us, 2));
    g.computeBoundingBox(); const c = g.boundingBox.getCenter(new THREE.Vector3()); g.userData.c = c.clone(); g.translate(-c.x, -c.y, -c.z); g.computeVertexNormals(); g.computeBoundingSphere(); return g; }).filter(Boolean);
  CUTS.set(geo, P); return P;
}
// the torn section: ribs and decks, white-hot at first, then orange, then cold. Four steps of heat, shared by every wreck
const tornM = [];
function torn(step) { if (tornM[step]) return tornM[step]; const heat = [2.6, 1.3, .5, .06][step], m = new THREE.MeshStandardNodeMaterial({ color: 0x17120f, roughness: .9, metalness: .3, side: THREE.DoubleSide });
  const p = positionGeometry, n = mx_noise_float(p.mul(17)).mul(.5).add(.5), rib = smoothstep(.36, .5, abs(fract(p.y.mul(46)).sub(.5))).max(smoothstep(.4, .5, abs(fract(p.z.mul(24)).sub(.5))));
  m.emissiveNode = mix(vec3(.9, .16, .03), vec3(1, .62, .28), n).mul(smoothstep(.25, .85, n)).mul(rib.mul(.7).oneMinus()).mul(heat); return tornM[step] = m; }
export function makeBreak(H, mats, seed) { // a group of pieces, to be placed where the ship was
  const g = new THREE.Group(); let sd = (seed * 7919 + 13) >>> 0; const rnd = () => { sd = (sd * 1664525 + 1013904223) >>> 0; return sd / 4294967296 - .5; };
  g.userData.parts = pieces(H.geo).map((geo, i, A) => { const m = new THREE.Mesh(geo, [...mats.slice(0, 8), torn(0)]); m.castShadow = m.receiveShadow = true; const c = geo.userData.c, f = A.length > 1 ? i / (A.length - 1) - .5 : 0;
    const q = { m, c, d: new THREE.Vector3(f * 1.3 + rnd() * .2, rnd() * .55, rnd() * .7), w: new THREE.Vector3(rnd() * .5, rnd() * .22, rnd() * .3) }; g.add(m); return q; });
  return g;
}
export function poseBreak(g, t, spread = 1) { // t: seconds since she broke. They part fast, then coast
  const k = (1 - Math.exp(-t / 5)) * spread * .62 + Math.min(t, 40) * .004, r = 9 * (1 - Math.exp(-t / 9)), st = t < 2.5 ? 0 : t < 7 ? 1 : t < 16 ? 2 : 3;
  for (const q of g.userData.parts) { q.m.position.copy(q.c).addScaledVector(q.d, k); q.m.rotation.set(q.w.x * r, q.w.y * r, q.w.z * r); if (g.userData.st !== st) q.m.material[8] = torn(st); }
  g.userData.st = st;
}
