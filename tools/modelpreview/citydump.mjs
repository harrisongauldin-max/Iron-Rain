import { cityGeo } from './js/groundmodels.js';
import fs from 'fs';
const CH = 28, out = {};
let seed = 7; const r = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const blocks = []; const R = 5;
const N = 14; for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) { const d = Math.hypot(i + .5 - N / 2, j + .5 - N / 2) * CH, cr = N / 2 * CH; if (d > cr * .95) continue; if (i % 4 === 0 || j % 4 === 0) continue; if (r() < .04) continue; blocks.push({ i: i + 8, j: j + 4, h: 8 + r() * 26 * (1 - d / cr) + (d < cr * .3 ? 30 * r() : 0) }); }
for (const w of ['luna','mars','mercury','venus','earth','phobos','deimos','_ice']) {
  const g = cityGeo(blocks, CH, () => 0, null, w);
  out[w] = { p: Array.from(g.attributes.position.array, v => Math.round(v * 10) / 10), c: Array.from(g.attributes.color.array, v => Math.round(v * 100) / 100), n: Array.from(g.attributes.normal.array, v => Math.round(v * 100) / 100), e: Array.from(g.attributes.em.array), r: Array.from(g.attributes.role.array), tris: g.attributes.position.count / 3, blocks: blocks.length };
}
for (const k in out) fs.writeFileSync('city_' + k + '.json', JSON.stringify(out[k]));
console.log(Object.entries(out).map(([k, v]) => k + ':' + Math.round(v.tris / v.blocks)).join(' '));
