import { figureGeo, figureMaterial, mapPieceGeo, mapPieceMaterial, BUDGET, triCount } from './js/groundmodels.js';
import fs from 'fs';
const out = {}; let bad = 0;
for (const k of ['droppod', 'shieldgen', 'fieldgen', 'skygun', 'shield']) { const g = figureGeo(k), b = g.boundingBox, t = triCount(k), A = g.attributes; let nan = 0; for (const v of A.position.array) if (!Number.isFinite(v)) nan++;
  const ok = t <= BUDGET[k] && !nan; if (!ok) bad++; console.log(k.padEnd(10), t, '/', BUDGET[k], ok ? 'ok' : 'BAD', 'x', (b.max.x - b.min.x).toFixed(1), 'y', b.min.y.toFixed(1), b.max.y.toFixed(1), 'z', b.min.z.toFixed(1), b.max.z.toFixed(1), figureMaterial(k).isMaterial);
  const sc = k === 'shield' ? 10 : 1; out[k] = { p: Array.from(A.position.array, v => v * sc), c: Array.from(A.color.array), n: Array.from(A.normal.array), t: Array.from(A.tm.array), e: Array.from(A.em.array) }; }
console.log(mapPieceGeo('shield') === figureGeo('shield'), mapPieceMaterial('shield', 'rim').userData.owner);
fs.writeFileSync('figs.json', JSON.stringify(out)); process.exit(bad);
