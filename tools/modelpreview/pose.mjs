// poses a figure the crude way (rotate whole parts about the rig's pivots by bone) to look at the joints bent hard
import { figureGeo } from './js/groundmodels.js';
import { RIG } from './js/groundanim.js';
import fs from 'fs';
const out = {};
for (const k of ['inf', 'obs', 'gold', 'shell']) {
  const g = figureGeo(k).clone(), R = RIG[k], P = g.attributes.position, N = g.attributes.normal; let o = 0;
  const rotX = (i, piv, a) => { const y = P.getY(i) - piv[1], z = P.getZ(i) - piv[2], c = Math.cos(a), s = Math.sin(a); P.setY(i, piv[1] + y * c - z * s); P.setZ(i, piv[2] + y * s + z * c); const ny = N.getY(i), nz = N.getZ(i); N.setY(i, ny * c - nz * s); N.setZ(i, ny * s + nz * c); };
  for (const cnt of g.userData.parts) { let mn = [1e9,1e9,1e9], mx = [-1e9,-1e9,-1e9];
    for (let i = o; i < o + cnt; i++) { const v = [P.getX(i), P.getY(i), P.getZ(i)]; for (let a = 0; a < 3; a++) { mn[a] = Math.min(mn[a], v[a]); mx[a] = Math.max(mx[a], v[a]); } }
    const c = mn.map((m, a) => (m + mx[a]) / 2), sz = mn.map((m, a) => mx[a] - m); const b = R.classify(c, sz);
    for (let i = o; i < o + cnt; i++) {
      if (b === 2 || b === 11) { rotX(i, R.kneeR, 1.75); }          // right shin and foot: knee bent 100° (heel back)
      if (b === 1 || b === 2 || b === 11) rotX(i, R.hipR, -.6);      // right thigh swung forward 35°
      if (b === 13) rotX(i, R.elR, -1.4);                             // right forearm up 80°
      if (b === 6) rotX(i, R.neck, -.3);                               // head nod
      if (b === 5 || b === 6 || b === 7 || b === 8 || b === 13 || b === 14) rotX(i, R.waist, .25); // spine bend
    }
    o += cnt; }
  out[k] = { p: Array.from(P.array), c: Array.from(g.attributes.color.array), n: Array.from(N.array), t: Array.from(g.attributes.tm.array), e: Array.from(g.attributes.em.array) };
}
fs.writeFileSync('figs.json', JSON.stringify(out));
