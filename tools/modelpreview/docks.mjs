import * as THREE from 'three';
import { venusDocks, ganymedeDocks } from './js/yards.js';
import fs from 'fs';
const mat = c => ({ color: c }); const M = { hull: mat('#6a6a74'), armour: mat('#5c5c66'), dark: mat('#2a2a30'), trim: mat('#c9a24c'), lt: mat('#ffe0a0') };
const out = {};
for (const [name, Y, R0] of [['venus', venusDocks(3631 + 600, 3631, M, mat('#8a6a5a'), 'soc', mat('#c9a24c')), 4231], ['ganymede', ganymedeDocks(1580 + 200, 1580, M, mat('#7a8a9a'), 'rim'), 1780]]) {
  const p = [], c = [], n = [], add = (geo, m4, col) => { const g = geo.index ? geo.toNonIndexed() : geo; const P = g.attributes.position, v = new THREE.Vector3(), nm = new THREE.Matrix3().getNormalMatrix(m4); g.computeVertexNormals(); const N = g.attributes.normal; const rgb = new THREE.Color(col);
    for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i).applyMatrix4(m4); if (Math.abs(v.x - R0) > 900 || Math.abs(v.z) > 2200) { p.push(0, 0, 0); n.push(0, 1, 0); c.push(0, 0, 0); continue; } p.push(v.x - R0, v.y, v.z); v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); n.push(v.x, v.y, v.z); c.push(rgb.r, rgb.g, rgb.b); } };
  Y.g.updateMatrixWorld(true);
  Y.g.traverse(o => { if (o.isInstancedMesh) { const m = new THREE.Matrix4(); for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, m); m.premultiply(o.matrixWorld); add(o.geometry, m, o.material.color); } } else if (o.isMesh) add(o.geometry, o.matrixWorld, o.material.color || '#888888'); });
  out[name] = { p, c, n, t: new Array(p.length / 3).fill(0), e: new Array(p.length / 3).fill(0) }; console.log(name, p.length / 9, 'tris');
}
fs.writeFileSync('figs.json', JSON.stringify(out));
