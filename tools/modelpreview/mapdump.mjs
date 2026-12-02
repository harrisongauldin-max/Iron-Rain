import { mapPieceGeo, mapPieceMaterial, MAP_KINDS, BUDGET, triCount } from './js/groundmodels.js';
import fs from 'fs';
const out = {}; let bad = 0;
for (const k of MAP_KINDS) { const g = mapPieceGeo(k), b = g.boundingBox, t = triCount(k), ok = t <= BUDGET[k]; if (!ok) bad++;
  const A = g.attributes; let nan = 0; for (const v of A.position.array) if (!Number.isFinite(v)) nan++;
  console.log(k.padEnd(8), 'tris', String(t).padStart(5), '/', BUDGET[k], ok ? 'ok' : 'OVER', 'h', (b.max.y - b.min.y).toFixed(3), 'minY', b.min.y.toFixed(3), 'w', (b.max.x - b.min.x).toFixed(2), 'd', (b.max.z - b.min.z).toFixed(2), nan ? 'NaN ' + nan : '');
  const sc = 10; out[k] = { p: Array.from(A.position.array, v => v * sc), c: Array.from(A.color.array), n: Array.from(A.normal.array), t: Array.from(A.tm.array), e: Array.from(A.em.array) }; }
const mats = new Set(); for (const k of MAP_KINDS) for (const f of ['rising', 'core', 'rim', null]) { const m = mapPieceMaterial(k, f); if (!m || !m.isMaterial) { bad++; console.log('no material', k, f); } mats.add(m); if (mapPieceMaterial(k, f) !== m) { bad++; console.log('not cached', k, f); } }
console.log('materials', mats.size, [...mats].map(m => m.userData.owner).join(' '), 'alt', mapPieceMaterial('army', '#c070ff').userData.owner, 'unknown kind', mapPieceGeo('nope'));
fs.writeFileSync('figs.json', JSON.stringify(out)); process.exit(bad ? 1 : 0);
