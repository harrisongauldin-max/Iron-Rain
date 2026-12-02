import { figureGeo, KINDS, PLANNED } from './js/groundmodels.js';
import fs from 'fs';
const out = {};
for (const k of [...KINDS, 'corpse', 'corpse_obs', 'corpse_gold', 'corpse_shell', 'stork', ...PLANNED]) { const g = figureGeo(k); out[k] = { p: Array.from(g.attributes.position.array), c: Array.from(g.attributes.color.array), n: Array.from(g.attributes.normal.array), t: Array.from(g.attributes.tm.array), e: Array.from(g.attributes.em.array) }; }
fs.writeFileSync('figs.json', JSON.stringify(out));
