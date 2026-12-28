// Custom battles: two to four fleets over a world you choose, in the light you choose, with no campaign round them.
// The start menu's third choice. It lays out a campaign state holding nothing but these fleets and hands it to
// battle.js; nothing is written back or saved, and a campaign saved earlier is untouched.
import { S } from './state.js';
import * as K from './camp.js';
import { C } from './camp.js';
import * as CM from './command.js';
import { BODIES, DEFS, FACTIONS, factionDefs } from './data.js';
import { bodyOf, setupBodies } from './solar.js';
import { fightBattle } from './battle.js';
import * as TR from './trial.js';
import * as TE from './tech.js';
import { buildIcon } from './render.js';
import * as SC from './scenario.js';

export const POW = { rep: 'Republic', soc: 'Remnant', rim: 'Rim' };
export const WORLDS_C = ['mercury', 'venus', 'earth', 'luna', 'mars', 'phobos', 'ceres', 'jupiter', 'io', 'europa', 'ganymede', 'callisto', 'saturn', 'titan', 'uranus', 'neptune', 'triton', 'pluto', 'eris'];
// where round the world the attackers come in and the fight is, as a turn from the line to the Sun (the planets go
// round towards minus here, so the side turning into the light is a quarter turn to plus)
export const LIGHT = {
  sunrise: { name: 'Sunrise', off: Math.PI / 2, say: 'Over the edge of night, on the side turning into the light. The attackers have the Sun low to one side.', conv: 'Over the edge of night, on the side turning into the light. The convoy comes in with the Sun low to one side.' },
  day: { name: 'Day', off: 0, say: 'Over the lit face. The attackers come out of the Sun, and are hard to see until they fire.', conv: 'Over the lit face. The convoy comes in with the Sun behind it.' },
  sunset: { name: 'Sunset', off: -Math.PI / 2, say: 'Over the edge of night, on the side turning into the dark. The attackers have the Sun low to the other side.', conv: 'Over the edge of night, on the side turning into the dark. The convoy comes in with the Sun low to the other side.' },
  night: { name: 'Night', off: Math.PI, say: 'In the world’s shadow. The Sun is behind the world, and only drives and gunfire light the hulls.' },
};
const HULLS = { rep: ['corsair', 'corvette', 'frigate', 'destroyer', 'torch', 'dread', 'moonbreaker'], soc: ['corvette', 'frigate', 'destroyer', 'torch', 'dread', 'moonbreaker'], rim: ['corvette', 'raider', 'frigate', 'destroyer', 'torch', 'dread'] };
const light = p => p === 'rep' ? 'corsair' : 'corvette', big = p => p === 'rim' ? { raider: 4 } : { moonbreaker: 1 };
const SIZE = {
  patrol: ['Patrol', p => ({ [light(p)]: 2, frigate: 2 })],
  squadron: ['Squadron', p => ({ [light(p)]: 2, frigate: 3, destroyer: 2, torch: 1 })],
  battle: ['Battle fleet', p => ({ [light(p)]: 2, frigate: 4, destroyer: 3, torch: 2, dread: 1 })],
  armada: ['Armada', p => ({ frigate: 5, destroyer: 4, torch: 2, dread: 2, ...big(p) })],
};
const MAX_SHIPS = 20, MAX_HULL = { moonbreaker: 1, dread: 4 };
export const maxOf = t => MAX_HULL[t] || 10;
const NAMES = { rep: ['White Fleet', 'Home Fleet', 'Fourth Fleet'], soc: ['Ash Armada', 'First Fleet', 'Heliopolis Garrison'], rim: ['Dust Armada', 'Saturn Watch', 'Callisto Guard'] };
const OPENS = ['patrol', 'squadron', 'battle'];
const KEY = 'ir.custom';
const mkFleet = (side, p, size) => ({ side, comp: SIZE[size][1](p), cmdr: null, cls: {} }); // cls: hull -> the design it is built to, none for the yard's own fit
const design = (p, f, t) => f.cls && f.cls[t] ? TR.designs(p).find(c => c.id === f.cls[t] && c.hull === t) || null : null;
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fresh = () => ({ type: 'fleet', transports: 6, waves: 5, open: 'patrol', pow: ['rep', 'soc'], att: 0, world: 'mars', light: 'sunrise', fleets: [mkFleet(0, 'rep', 'battle'), mkFleet(1, 'soc', 'battle')] });
export let X = load();
const total = f => Object.values(f.comp).reduce((a, n) => a + n, 0);
const val = (p, f) => { const D = factionDefs(K.BLOCS[p]); return Object.entries(f.comp).reduce((a, [t, n]) => a + Math.round(n * ((D[t] || DEFS[t]).value || 50) * (design(p, f, t) ? TE.specOf(design(p, f, t).s).ar : 1)), 0); };
// what was fought last time, checked piece by piece: a hull or a world the game no longer has must not break the menu
function load() {
  try { return clean(JSON.parse(localStorage.getItem(KEY))); } catch (e) { return fresh(); }
}
export function clean(d) {
  const o = fresh(); if (!d || !Array.isArray(d.pow) || !Array.isArray(d.fleets)) return o;
  if (HULLS[d.pow[0]] && HULLS[d.pow[1]] && d.pow[0] !== d.pow[1]) o.pow = [d.pow[0], d.pow[1]];
  if (SC.TYPES[d.type]) o.type = d.type; if (SC.TRANSPORTS.includes(d.transports)) o.transports = d.transports; if (SC.WAVES.includes(d.waves)) o.waves = d.waves; if (OPENS.includes(d.open)) o.open = d.open;
  o.att = d.att === 1 ? 1 : 0; if (WORLDS_C.includes(d.world)) o.world = d.world; if (LIGHT[d.light]) o.light = d.light;
  const L = d.fleets.slice(0, 4).map(f => { const s = f && f.side === 1 ? 1 : 0, comp = {}; let room = MAX_SHIPS; for (const t of HULLS[o.pow[s]]) { const n = Math.min(room, maxOf(t), Math.max(0, Math.floor(+((f && f.comp) || {})[t] || 0))); if (n) { comp[t] = n; room -= n; } } const cls = {}; for (const t in comp) if (design(o.pow[s], f, t)) cls[t] = f.cls[t]; return { side: s, comp, cls, cmdr: CM.LORE[o.pow[s]].some(c => c.name === f.cmdr) ? f.cmdr : null }; });
  if (L.some(f => f.side === 0) && L.some(f => f.side === 1)) o.fleets = L; return o;
}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(X)); } catch (e) { /* no storage: it is only a convenience */ } };
// against waves the enemy's fleets are not chosen one by one: they follow from how strong the first is
const inUse = f => X.type !== 'waves' || f.side === 0;
export const ready = () => X.fleets.every(f => !inUse(f) || total(f) > 0);
const wave = n => { const p = X.pow[1]; return SC.waveComp(p, HULLS[p], SC.compValue(p, SIZE[X.open][1](p)), n); };

// ---------------------------------------------------------------- the battle
export async function start(difficulty) {
  setupBodies(); const [me, foe] = X.pow, w = X.world, b = bodyOf(w);
  K.newCampaign(me, difficulty, null, {}); C.on = false; // on: a campaign that is saved. This is only somewhere to fight
  C.fleets = []; C.senateHold = null; C.engage = []; for (const k in C.worlds) C.worlds[k].siege = null;
  for (const c of C.cmdrs) { c.fleet = null; if (c.state === 'fleet') c.state = 'pool'; }
  // the light: which side of the world they meet on. A moon is put on that side of its planet, so the way in is clear
  const host = b.kind === 'moon' ? BODIES[b.parent] : b, ang = Math.atan2(-host.y, -host.x) + LIGHT[X.light].off; if (b.kind === 'moon') b.phase = ang;
  const ids = [], count = [0, 0];
  // in an escort and against waves the enemy is the one who comes to us
  const at = X.type === 'fleet' ? X.att : 1, F = X.fleets.filter(inUse); if (X.type === 'waves') F.push({ side: 1, comp: wave(1), cmdr: null });
  const named = F.map(f => f.cmdr && C.cmdrs.find(c => c.name === f.cmdr && c.state === 'pool'));
  for (const p of X.pow) C.classes = { ...C.classes, [p]: JSON.parse(JSON.stringify(TR.designs(p))) };
  F.forEach((f, i) => { const p = X.pow[f.side], fl = K.fleet(p, w, f.comp, f.side && X.type === 'waves' ? 'Wave 1' : NAMES[p][count[f.side]++]); ids.push(fl.id); for (const s of fl.ships) if (design(p, f, s.t)) s.cls = f.cls[s.t];
    CM.assign(named[i] && !named[i].fleet ? named[i] : CM.makeCmdr(p, { rank: 1 }), fl); });
  const att = X.pow[at], def = X.pow[1 - at];
  return fightBattle({ custom: true, world: w, att, def, atts: [att], defs: [def], fleets: ids, withWorld: false, ang, light: X.light, type: X.type, transports: X.transports, waves: X.waves, waveComp: wave });
}

// ---------------------------------------------------------------- the setup screen
const pics = {}, pic = (t, p) => pics[t + p] || (pics[t + p] = buildIcon(t, K.BLOCS[p]).toDataURL());
const hex = c => typeof c === 'number' ? '#' + c.toString(16).padStart(6, '0') : c;
const TINT = { mercury: '#a39a8f', venus: '#e2c58c', earth: '#4d82b8', luna: '#b9b6b0', mars: '#c2643c', phobos: '#8f8176', ceres: '#8d8a86', jupiter: '#cfa57c', io: '#dcc55c', europa: '#cdbfa8', ganymede: '#9c9082', callisto: '#756a60', saturn: '#e0c890', titan: '#d79a45', uranus: '#9fd6dc', neptune: '#4a74d0', triton: '#cbb9b4', pluto: '#c9a88c', eris: '#d5d3d0' };
// the world as the attackers see it coming in, and as it is lit
const disc = (k, r) => { const x = { sunrise: 'M0,-R A R,R 0 0 1 0,R Z', sunset: 'M0,-R A R,R 0 0 0 0,R Z' }[k]; return `<svg viewBox="${-r - 3} ${-r - 3} ${2 * r + 6} ${2 * r + 6}"><circle r="${r}" class="dk"/>${k === 'day' ? `<circle r="${r}" class="lt"/>` : k === 'night' ? `<circle r="${r + .6}" class="rim"/>` : `<path class="lt" d="${x.replace(/R/g, r)}"/>`}</svg>`; };
// the design a hull is built to, once there is one of it in the fleet and a design to choose
const fitSel = (f, i, p, t, n) => { const L = n ? TR.designs(p).filter(c => c.hull === t) : [], now = design(p, f, t); return L.length ? ` <select data-cb="cls" data-i="${i}" data-v="${t}" aria-label="Design" title="${esc(now ? TR.fitText(now.s) : 'The yard’s own fit')}"><option value="">Standard fit</option>${L.map(c => `<option value="${c.id}" ${now === c || now && now.id === c.id ? 'selected' : ''}>${esc(c.name)}-class</option>`).join('')}</select>` : ''; };
let root = null;
export function initCustom(el) { root = el; el.addEventListener('click', click); el.addEventListener('change', e => { const q = e.target.closest('[data-cb=cls]'); if (q) { const f = X.fleets[+q.dataset.i]; f.cls = { ...f.cls, [q.dataset.v]: q.value }; if (!q.value) delete f.cls[q.dataset.v]; save(); draw(); return; } const s = e.target.closest('[data-cb=cmdr]'); if (!s) return; const f = X.fleets[+s.dataset.i], n = s.value || null; for (const o of X.fleets) if (n && o !== f && o.side === f.side && o.cmdr === n) o.cmdr = null; f.cmdr = n; save(); draw(); }); }
export function draw(note) {
  if (!root) return; const v = [0, 1].map(s => X.fleets.reduce((a, f) => a + (f.side === s ? val(X.pow[s], f) : 0), 0)), col = p => hex(FACTIONS[K.BLOCS[p]].col.main), n = s => X.fleets.filter(f => f.side === s).length;
  const card = (f, i) => { const p = X.pow[f.side], no = X.fleets.slice(0, i).filter(o => o.side === f.side).length, T = total(f), D = factionDefs(K.BLOCS[p]);
    return `<div class="cbf"><div class="cbh"><b>${NAMES[p][no]}</b><span>${T} ship${T === 1 ? '' : 's'} · ${val(p, f).toLocaleString('en-US')}</span>${n(f.side) > 1 ? `<button class="btn sm" data-cb="rem" data-i="${i}" title="Take this fleet out of the battle">Remove</button>` : ''}</div>
      <div class="cbz">${Object.entries(SIZE).map(([k, [nm, mk]]) => { const c = mk(p), same = HULLS[p].every(t => (c[t] || 0) === (f.comp[t] || 0)); return `<button class="btn sm ${same ? 'on' : ''}" data-cb="size" data-i="${i}" data-v="${k}">${nm}</button>`; }).join('')}</div>
      <div class="cbs">${HULLS[p].map(t => { const c = f.comp[t] || 0; return `<div class="${c ? '' : 'none'}"><img src="${pic(t, p)}" alt=""><span>${(D[t] || DEFS[t]).name}${fitSel(f, i, p, t, c)}</span><button data-cb="sub" data-i="${i}" data-v="${t}" ${c ? '' : 'disabled'} aria-label="One fewer">−</button><b>${c}</b><button data-cb="add" data-i="${i}" data-v="${t}" ${c < maxOf(t) && T < MAX_SHIPS ? '' : 'disabled'} aria-label="One more">+</button></div>`; }).join('')}</div>
      <label class="cbc">Commander <select data-cb="cmdr" data-i="${i}"><option value="">An officer of the line</option>${CM.LORE[p].map(c => `<option ${c.name === f.cmdr ? 'selected' : ''}>${c.name}</option>`).join('')}</select></label></div>`; };
  const side = s => `<div class="cbside" style="--tc:${col(X.pow[s])}"><div class="cbt"><span class="lbl">${s ? 'The enemy' : 'Your side'}</span>${Object.entries(POW).map(([k, nm]) => `<button class="btn sm ${X.pow[s] === k ? 'on' : ''}" data-cb="pow" data-s="${s}" data-v="${k}">${nm}</button>`).join('')}</div>${s && X.type === 'waves' ? waves() : X.fleets.map((f, i) => f.side === s ? card(f, i) : '').join('')}${(s === 0 || X.type !== 'waves') && X.fleets.length < 4 && n(s) < 3 ? `<button class="btn sm cbadd" data-cb="more" data-s="${s}">+ Add a fleet</button>` : ''}</div>`;
  // the enemy that comes in waves: how strong the first, how many, and what each will bring
  const waves = () => { const N = X.waves || 8, D = factionDefs(K.BLOCS[X.pow[1]]); return `<div class="cbf"><div class="cbh"><b>The first wave</b></div><div class="cbz">${OPENS.map(k => `<button class="btn sm ${X.open === k ? 'on' : ''}" data-cb="open" data-v="${k}">${SIZE[k][0]}</button>`).join('')}</div>
      <div class="cbh cbn"><b>How many waves</b></div><div class="cbz">${SC.WAVES.map(k => `<button class="btn sm ${X.waves === k ? 'on' : ''}" data-cb="waves" data-v="${k}">${k || 'Until we fall'}</button>`).join('')}</div>
      <div class="cbwv">${Array.from({ length: N }, (_, i) => { const c = wave(i + 1); return `<div><em>${i + 1}</em><span>${HULLS[X.pow[1]].filter(t => c[t]).reverse().map(t => `<i title="${(D[t] || DEFS[t]).name}"><img src="${pic(t, X.pow[1])}" alt="${(D[t] || DEFS[t]).name}">${c[t]}</i>`).join('')}</span><b>${val(X.pow[1], { comp: c }).toLocaleString('en-US')}</b></div>`; }).join('')}${X.waves ? '' : '<p>And so on, each a third stronger, until your last ship is gone.</p>'}</div></div>`; };
  const foes = X.type === 'waves', ours = X.type === 'fleet' ? null : X.type === 'convoy' ? `<div class="lbl">The convoy</div><div class="cbz">${SC.TRANSPORTS.map(k => `<button class="btn sm ${X.transports === k ? 'on' : ''}" data-cb="transports" data-v="${k}">${k} transports</button>`).join('')}</div>` : '';
  const nm = bodyOf(X.world) ? bodyOf(X.world).name : X.world, sc = root.closest('.card'), top = sc ? sc.scrollTop : 0;
  root.innerHTML = `${note ? `<div class="cbnote ${note.won ? 'good' : 'bad'}">${note.text}</div>` : ''}
    <div class="lbl">The battle</div><div class="cbty">${Object.entries(SC.TYPES).map(([k, t]) => `<button class="${X.type === k ? 'on' : ''}" data-cb="type" data-v="${k}"><b>${t.name}</b><span>${t.say}</span></button>`).join('')}</div>
    <div class="lbl">The world</div><div class="cbw">${WORLDS_C.map(k => `<button class="${k === X.world ? 'on' : ''}" data-cb="world" data-v="${k}"><i style="--wc:${TINT[k]}"></i>${bodyOf(k) ? bodyOf(k).name : k}</button>`).join('')}</div>
    <div class="lbl">The light</div><div class="cbl" style="--wc:${TINT[X.world]}">${Object.entries(LIGHT).map(([k, L]) => `<button class="${k === X.light ? 'on' : ''}" data-cb="light" data-v="${k}">${disc(k, 17)}<b>${L.name}</b></button>`).join('')}<p>${(X.type === 'convoy' && LIGHT[X.light].conv) || LIGHT[X.light].say}</p></div>
    ${ours != null ? ours : `<div class="lbl">Who holds ${nm}</div><div class="cbz">${[[0, 'You attack'], [1, 'You defend']].map(([k, t]) => `<button class="btn sm ${X.att === k ? 'on' : ''}" data-cb="att" data-v="${k}">${t}</button>`).join('')}</div>`}
    <div class="cbbal ${foes ? 'hide' : ''}" title="Strength of the two sides"><b>${v[0].toLocaleString('en-US')}</b><span><i style="width:${(v[0] / Math.max(1, v[0] + v[1]) * 100).toFixed(1)}%;background:${col(X.pow[0])}"></i><i style="flex:1;background:${col(X.pow[1])}"></i></span><b>${v[1].toLocaleString('en-US')}</b></div>
    <div class="cbsides">${side(0)}${side(1)}</div>`;
  if (sc) sc.scrollTop = top; const go = document.getElementById('start'); if (go && S.menuMode === 'custom') go.disabled = !ready();
}
function click(e) {
  const b = e.target.closest('[data-cb]'); if (!b || b.disabled || b.tagName === 'SELECT') return; const d = b.dataset, k = d.cb, f = X.fleets[+d.i];
  if (k === 'type' || k === 'open') X[k] = d.v; else if (k === 'transports' || k === 'waves') X[k] = +d.v;
  else if (k === 'world') X.world = d.v; else if (k === 'light') X.light = d.v; else if (k === 'att') X.att = +d.v;
  else if (k === 'pow') { const s = +d.s, was = X.pow[s]; if (was === d.v) return; if (X.pow[1 - s] === d.v) turn(1 - s, was); turn(s, d.v); }
  else if (k === 'size') f.comp = SIZE[d.v][1](X.pow[f.side]);
  else if (k === 'add') f.comp[d.v] = Math.min(maxOf(d.v), (f.comp[d.v] || 0) + 1);
  else if (k === 'sub') { f.comp[d.v]--; if (f.comp[d.v] <= 0) delete f.comp[d.v]; }
  else if (k === 'more') X.fleets.push(mkFleet(+d.s, X.pow[+d.s], 'squadron'));
  else if (k === 'rem') X.fleets.splice(+d.i, 1);
  save(); draw();
}
// a side changes its colours: the hulls the new power does not build become their nearest match
function turn(s, p) { X.pow[s] = p; for (const f of X.fleets) if (f.side === s) { f.cmdr = null; f.cls = {}; const c = {}; for (const t in f.comp) { const to = HULLS[p].includes(t) ? t : t === 'corsair' ? 'corvette' : t === 'raider' ? 'frigate' : 'dread'; const n = Math.min(maxOf(to), (c[to] || 0) + f.comp[t]); c[to] = n; } f.comp = c; } }
export const summary = r => ({ won: r.won, text: `${r.won ? 'Victory' : 'Defeat'} over ${bodyOf(r.world).name}. ${r.scen ? r.scen.text + '. ' : ''}You lost ${r.lost[0]} of ${r.of[0]} ships; the enemy lost ${r.lost[1]} of ${r.of[1]}.` });
