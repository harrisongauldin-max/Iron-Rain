import { figureGeo, triCount, BUDGET, KINDS, PLANNED } from './js/groundmodels.js';
for (const k of [...KINDS, 'corpse', 'stork', ...PLANNED]) { const g = figureGeo(k), b = g.boundingBox; const tr = triCount(k); console.log(k.padEnd(8), String(tr).padStart(6), tr <= BUDGET[k] ? 'ok ' : 'OVER', 'bbox', [b.min, b.max].map(v => [v.x, v.y, v.z].map(n => n.toFixed(1)).join(',')).join(' → ')); }
