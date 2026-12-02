import * as THREE from 'three';
const _v = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3(); const clampN = (v, a, b) => v < a ? a : v > b ? b : v;
const snapIn = (v, half, hin) => Math.abs(Math.abs(v) - half) < 1e-5 ? v : Math.abs(v) < 1e-9 ? 0 : Math.sign(v) * hin;
function rb(w, h, d, r) {
  const seg = 3, g = new THREE.BoxGeometry(w, h, d, seg, seg, seg), p = g.attributes.position, n = g.attributes.normal; r = Math.min(r, w / 2, h / 2, d / 2); const hx = w / 2 - r, hy = h / 2 - r, hz = d / 2 - r;
  for (let i = 0; i < p.count; i++) { _v.fromBufferAttribute(p, i); _v.set(snapIn(_v.x, w / 2, hx), snapIn(_v.y, h / 2, hy), snapIn(_v.z, d / 2, hz)); _c.set(clampN(_v.x, -hx, hx), clampN(_v.y, -hy, hy), clampN(_v.z, -hz, hz)); _d.subVectors(_v, _c); if (_d.lengthSq() < 1e-10) _d.fromBufferAttribute(n, i); _d.normalize(); p.setXYZ(i, _c.x + _d.x * r, _c.y + _d.y * r, _c.z + _d.z * r); n.setXYZ(i, _d.x, _d.y, _d.z); }
  return g;
}
const g = rb(20, 20, 20, .8); const p = g.attributes.position, n = g.attributes.normal; const ys = new Set(); for (let i = 0; i < p.count; i++) ys.add(p.getY(i).toFixed(2)); console.log([...ys].sort((a, b) => a - b).join(' '));
let s = ''; for (let i = 0; i < p.count; i++) if (p.getY(i) > 9.99) s += `(${p.getX(i).toFixed(1)},${p.getZ(i).toFixed(1)} n=${n.getX(i).toFixed(2)},${n.getY(i).toFixed(2)},${n.getZ(i).toFixed(2)}) `; console.log(s);
