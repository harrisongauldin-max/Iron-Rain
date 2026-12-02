import { cityPlan } from './js/ground.js';
const CH=28; let seed = 7; const r = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const blocks = []; const N = 14; for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) { const d = Math.hypot(i + .5 - N / 2, j + .5 - N / 2) * CH, cr = N / 2 * CH; if (d > cr * .95) continue; if (i % 4 === 0 || j % 4 === 0) continue; if (r() < .04) continue; blocks.push({ i, j, h: 8 }); }
for (const w of ['mars','mercury','venus','earth']) { const p = cityPlan(blocks, CH, w).plots; console.log(w, p.length, p.filter(q => q.grand).map(q => [q.i, q.j, q.d.toFixed(2)]).join(' | ')); }
const hashf = (a, b, m) => (((a * 73856093) ^ (b * 19349663) ^ m) >>> 0) % 1000 / 1000;
let cx0 = 0, cz0 = 0; for (const b of blocks) { cx0 += b.i + .5; cz0 += b.j + .5; } cx0 /= blocks.length; cz0 /= blocks.length; let R = 1; for (const b of blocks) R = Math.max(R, Math.hypot(b.i + .5 - cx0, b.j + .5 - cz0));
for (const b of blocks) if (b.i % 4 === 1 && b.j % 4 === 1) console.log(b.i, b.j, (Math.hypot(b.i + 1.5 - cx0, b.j + 1.5 - cz0) / R).toFixed(2), hashf(b.i, b.j, 11));
