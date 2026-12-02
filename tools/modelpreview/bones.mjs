import { figureGeo } from './js/groundmodels.js';
import { RIG } from './js/groundanim.js';
const NAME = ['pelvis','thighR','shinR','thighL','shinL','chest','head','armR','armL','cape','banner','footR','footL','foreR','foreL'];
for (const k of ['inf','rail','obs','gold','lead','shell']) {
  const g = figureGeo(k), R = RIG[k], P = g.attributes.position; let o = 0; const hist = {}; const odd = [];
  for (const cnt of g.userData.parts) { let mn = [1e9,1e9,1e9], mx = [-1e9,-1e9,-1e9];
    for (let i = o; i < o + cnt; i++) { const v = [P.getX(i), P.getY(i), P.getZ(i)]; for (let a = 0; a < 3; a++) { mn[a] = Math.min(mn[a], v[a]); mx[a] = Math.max(mx[a], v[a]); } }
    const c = mn.map((m, a) => (m + mx[a]) / 2), s = mn.map((m, a) => mx[a] - m); const b = R.classify(c, s); hist[NAME[b]] = (hist[NAME[b]] || 0) + 1;
    // sanity: a part centred below the knee must be a shin/foot, above the neck a head, etc.
    if (c[1] < R.kneeR[1] - .02 && Math.abs(c[0]) > .05 && ![2,4,11,12].includes(b)) odd.push(`${NAME[b]} low part at ${c.map(v => v.toFixed(2))}`);
    if (c[1] > R.neck[1] + .05 && Math.abs(c[0]) < .12 && b !== 6 && s[0] < .5) odd.push(`${NAME[b]} head part at ${c.map(v => v.toFixed(2))}`);
    o += cnt; }
  console.log(k, JSON.stringify(hist), odd.length ? 'ODD: ' + odd.join(' | ') : 'ok');
}
