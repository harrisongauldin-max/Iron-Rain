// The test fight: a ship design flown in a real battle before anything is paid for it. The shipwrights' hall
// (stratview.js, classUI) shows the bench drawn here; the fight is a custom battle (battle.js) on a copy of the campaign,
// with the campaign's own technology on both sides, and the campaign itself is put back untouched afterwards.
// It also keeps the designs a player has saved, in any campaign, so custom battles (custom.js) can fly them.
import { C } from './camp.js';
import * as K from './camp.js';
import * as TE from './tech.js';
import * as SV from './save.js';
import { bodyOf } from './solar.js';
import { fightBattle } from './battle.js';

const NAME = { rep: 'Republic', soc: 'Remnant', rim: 'Rim' }, GROUND = { rep: 'ceres', soc: 'venus', rim: 'saturn' }; // where each navy tries its ships
const MAX = 8, KEEP = 8, CAPS = { moonbreaker: 1, dread: 4 }, cap = t => CAPS[t] || MAX;
const clampN = (n, t) => Math.max(1, Math.min(cap(t), n));
export const T = { foe: null, hull: null, n: 2, m: 2, of: null };

// ---------------------------------------------------------------- the bench
export const foesOf = me => Object.keys(NAME).filter(p => p !== me).sort((a, b) => K.hostile(me, b) - K.hostile(me, a));
export const targets = p => { const D = K.defsOf(p); return K.roster(p).filter(t => D[t] && D[t].capture && !D[t].static); };
// what ships are worth in a fight, as auto-resolve counts them
const worth = (p, t, s) => K.shipVal(p, { t, hp: 1, crew: 1, ammo: 1, rank: 0 }) * (s ? TE.specOf(s).ar : 1);
function even(me, d) { T.m = clampN(Math.round(T.n * worth(me, d.hull, d.s) / worth(T.foe, T.hull)), T.hull); }
// the bench follows the hull on the drawing board: a new hull meets its own kind, as near even as the numbers allow
export function setup(me, d) {
  const F = foesOf(me); if (!F.includes(T.foe)) { T.foe = F[0]; T.of = null; }
  const L = targets(T.foe); if (T.of !== d.hull || !L.includes(T.hull)) { T.of = d.hull; T.hull = L.includes(d.hull) ? d.hull : L.includes('destroyer') ? 'destroyer' : L[0]; T.n = clampN(2, d.hull); even(me, d); }
  T.n = clampN(T.n, d.hull); T.m = clampN(T.m, T.hull);
}
export function act(me, d, k, v) {
  if (k === 'foe') { T.foe = v; if (!targets(v).includes(T.hull)) T.of = null; setup(me, d); even(me, d); }
  else if (k === 'hull') { T.hull = v; even(me, d); }
  else if (k === 'n') { T.n = clampN(T.n + +v, d.hull); }
  else if (k === 'm') { T.m = clampN(T.m + +v, T.hull); }
  else if (k === 'even') even(me, d);
}
export const armed = (me, t) => K.defsOf(me)[t].weapons.some(w => !['pd', 'flak'].includes(w[0]));
export const isStd = s => TE.SLOTS.every(S => (s[S.k] || TE.SLOT_STD[S.k]) === TE.SLOT_STD[S.k]);
export const fitText = s => TE.SLOTS.map(S => S.opts[s[S.k]]).filter(O => O && Object.keys(O.mul).length).map(O => O.name).join(' · ') || 'Standard fit';
// what stands between this design and the yards: the first fitting not yet researched, or null
export const lockedBy = (me, d) => { const D = K.defsOf(me)[d.hull]; for (const S of TE.SLOTS) { const w = TE.optWhy(me, D, S.k, d.s[S.k]); if (w) return `${S.opts[d.s[S.k]].name} ${w}`; } return null; };
const big = v => v >= 1000 ? (v / 1000).toFixed(v >= 1e4 ? 0 : 1) + 'k' : String(Math.round(v));
const mmss = t => Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0');

export function benchHTML(me, d, esc, icon) {
  setup(me, d); const D = K.defsOf(me)[d.hull], E = K.defsOf(T.foe), a = Math.round(T.n * worth(me, d.hull, d.s)), b = Math.round(T.m * worth(T.foe, T.hull)), std = isStd(d.s), lock = lockedBy(me, d);
  if (!armed(me, d.hull)) return `<div class="tb"><div class="dzh">Test fight</div><p class="dim">The ${esc(D.name)} carries no guns, so there is no fight to test it in.</p></div>`;
  const step = (k, n, max) => `<span class="tbn"><button data-dz="t:${k}:-1" ${n > 1 ? '' : 'disabled'} aria-label="One fewer">−</button><b>${n}</b><button data-dz="t:${k}:1" ${n < max ? '' : 'disabled'} aria-label="One more">+</button></span>`;
  const log = (C.trials || []).filter(r => r.hull === d.hull);
  const rows = log.map(r => `<tr><td><b>${esc(r.name)}</b><i>${esc(r.fit)}</i></td><td>${r.n} v ${r.m} ${esc(r.foe)}</td><td class="${r.won ? 'up' : 'dn'}">${r.won ? 'Won' : 'Lost'} · ${mmss(r.t)}</td><td>${r.lost[0]} of ${r.of[0]}</td><td>${r.lost[1]} of ${r.of[1]}</td><td>${big(r.dealt)}</td><td>${big(r.taken)}</td></tr>`).join('');
  return `<div class="tb"><div class="dzh">Test fight</div><p class="dim">Fly this design against a real enemy before you pay for it. Nothing in the campaign is spent or lost, and fittings you have not researched can be tried too.</p>
    <div class="tbr"><div class="tbs"><img src="${icon(d.hull, me)}" alt="">${step('n', T.n, cap(d.hull))}<div><b>${esc(d.name || D.name)}</b><i>${esc(fitText(d.s))}</i></div></div><span class="tbv">against</span>
      <div class="tbs"><img src="${icon(T.hull, T.foe)}" alt="">${step('m', T.m, cap(T.hull))}<div class="tbf"><span>${foesOf(me).map(p => `<button class="btn sm ${p === T.foe ? 'on' : ''}" data-dz="t:foe:${p}">${NAME[p]}</button>`).join('')}</span><span>${targets(T.foe).map(t => `<button class="btn sm ${t === T.hull ? 'on' : ''}" data-dz="t:hull:${t}">${E[t].name}</button>`).join('')}</span></div></div></div>
    <div class="tbg"><button class="btn go" data-dz="fight">Test fight ▸</button>${std ? '' : `<button class="btn" data-dz="fightstd" data-tip="The same fight in the yard’s own fit, to compare with">Same fight, standard fit</button>`}<button class="btn" data-dz="t:even" data-tip="Match the enemy’s numbers to yours">Even odds</button><span class="dim">Strength ${a.toLocaleString('en-US')} against ${b.toLocaleString('en-US')}</span>${lock ? `<em>${esc(lock)}: you can test it, but not save it yet</em>` : ''}</div>
    ${rows ? `<table class="tbl"><thead><tr><th>Tested</th><th>Against</th><th>Result</th><th>Ships lost</th><th>Enemy lost</th><th>Damage dealt</th><th>Taken</th></tr></thead><tbody>${rows}</tbody></table>` : ''}</div>`;
}

// ---------------------------------------------------------------- the fight
// d: { name, hull, s }. The live campaign is set aside whole and a copy of it fights; whatever the battle does to that
// copy goes with it. The copy is not "on", so nothing can save it over the player's own
export async function fight(me, d, std) {
  setup(me, d); const s = std ? { ...TE.SLOT_STD } : { ...TE.SLOT_STD, ...d.s }, D = K.defsOf(me)[d.hull], live = { ...C }, copy = JSON.parse(SV.snapshot()).C, plain = isStd(s);
  const foe = T.foe, w = GROUND[me] || 'ceres', b = bodyOf(w), n = T.n, m = T.m, hull = T.hull, swap = to => { for (const k of Object.keys(C)) delete C[k]; Object.assign(C, to); };
  let r = null, last = null;
  try {
    do {
      swap(JSON.parse(JSON.stringify(copy))); C.defs = {}; C.on = false; C.fleets = []; C.engage = []; C.worlds[w].siege = null;
      TE.classesOf(me).push({ id: 'trial', name: d.name || 'Test', hull: d.hull, s });
      const A = K.fleet(me, w, { [d.hull]: n }, 'Trials Squadron'), E = K.fleet(foe, w, { [hull]: m }, 'Opposing Squadron');
      if (!plain) for (const x of A.ships) x.cls = 'trial';
      // over the edge of night: the Sun stands to one side of both, and dazzles neither
      r = await fightBattle({ custom: true, trial: true, world: w, att: me, def: foe, atts: [me], defs: [foe], fleets: [A.id, E.id], withWorld: false, ang: Math.atan2(-b.y, -b.x) + Math.PI / 2, light: 'sunrise' });
      if (r && !r.left) last = r;
    } while (r && r.again);
  } finally { swap(live); }
  if (!last) return null;
  const rec = { name: plain ? D.name : d.name || 'Unnamed design', fit: fitText(s), hull: d.hull, n, m, foe: `${NAME[foe]} ${K.defsOf(foe)[hull].name}`, won: last.won, t: last.t, lost: last.lost, of: last.of, dealt: last.dmg[0], taken: last.dmg[1] };
  C.trials = [rec, ...(C.trials || [])].slice(0, KEEP); return rec;
}

// ---------------------------------------------------------------- the designs kept for custom battles
const KEY = 'ir.designs', HULLS_KEPT = 12;
const okClass = c => c && typeof c.id === 'string' && /^[\w:.-]{1,60}$/.test(c.id) && typeof c.name === 'string' && typeof c.hull === 'string' && c.s && TE.SLOTS.every(S => S.opts[c.s[S.k]]);
function shelf() { try { const d = JSON.parse(localStorage.getItem(KEY)); return d && typeof d === 'object' ? d : {}; } catch (e) { return {}; } }
const put = d => { try { localStorage.setItem(KEY, JSON.stringify(d)); } catch (e) { /* no storage: only a convenience */ } };
export const kept = p => { const L = shelf()[p]; return Array.isArray(L) ? L.filter(okClass) : []; };
export function keep(p, c) { const d = shelf(); d[p] = [JSON.parse(JSON.stringify(c)), ...kept(p).filter(x => x.id !== c.id)]; let n = 0; d[p] = d[p].filter(x => x.hull !== c.hull || ++n <= HULLS_KEPT); put(d); }
export function drop(p, id) { const d = shelf(); d[p] = kept(p).filter(x => x.id !== id); put(d); }
// every design a custom battle can fly for a power: the navy's own classes, with the player's changes and additions
export const designs = p => { const mine = kept(p), ids = new Set(mine.map(c => c.id)); return TE.presetClasses(p).filter(c => !ids.has(c.id)).concat(mine); };
