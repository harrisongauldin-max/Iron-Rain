import { cityPlan } from './js/ground.js';
const CH=28; let seed = 7; const r = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const blocks = []; const N = 14; for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) { const d = Math.hypot(i + .5 - N / 2, j + .5 - N / 2) * CH, cr = N / 2 * CH; if (d > cr * .95) continue; if (i % 4 === 0 || j % 4 === 0) continue; if (r() < .04) continue; blocks.push({ i: i + 8, j: j + 4, h: 8 }); }
for (const w of ['mars','mercury','venus','earth']) { const p = cityPlan(blocks, CH, w).plots, g = p.filter(q => q.grand); let n = 0; for (const a of g) for (const b of p) if (b !== a && Math.abs(b.x - a.x) < 1.5 * CH && Math.abs(b.z - a.z) < 1.5 * CH) n++; console.log(w, g.length, 'overlaps', n); }
