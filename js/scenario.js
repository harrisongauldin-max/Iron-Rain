// The other kinds of custom battle (custom.js sets them up, battle.js runs them):
//   convoy - our transports are 55,000 km out and must reach the world. Raiders come in on the flank of the course, each
//            of their fleets from its own side. The battle is won when half the transports are in
//   waves  - we hold the world against one fleet after another, each a third stronger than the last. Between waves the
//            crews have a short time to mend and rearm; calling the next wave early gives some of it up
// battle.js asks here how such a battle stands (check), what to say about it, and where the ships begin.
import { S } from './state.js';
import * as K from './camp.js';
import { C } from './camp.js';
import * as CM from './command.js';
import { BODIES, DEFS, factionDefs } from './data.js';
import { bodyOf } from './solar.js';
import { makeShip, relocate, groupList, shipName } from './sim.js';
import * as OPS from './ops.js';
import * as MO from './morale.js';
import * as EA from './enemyai.js';
import * as TC from './tactics.js';
import * as SNS from './sensors.js';

const hyp = Math.hypot;
export const TYPES = {
  fleet: { name: 'Fleet battle', say: 'Two sides, two to four fleets. The last one holding the field wins.' },
  convoy: { name: 'Escort a convoy', say: 'Bring your transports in to the world while raiders come at them from the flanks. Half of them must arrive.' },
  waves: { name: 'Hold against waves', say: 'Hold the world against one fleet after another, each a third stronger than the last. Your ships mend and rearm a little between them.' },
};
export const TRANSPORTS = [4, 6, 8], WAVES = [3, 5, 8, 0]; // 0: they keep coming until the line falls
export const GROW = 1.33, LULL = 40, PRESS = 300;          // seconds between waves; seconds in contact before the next comes anyway
const CONVOY_D = 55000, CONVOY_V = 170, RAID_D = 42000, WAVE_D = 40000;
const NOTE = { good: 0x9be8a8, bad: 0xff8a7a, gold: 0xffd27a };
const live = s => s && !s.dead && !s.offField && !s.surrendered && !s.derelict;
const fighting = s => live(s) && !s.def.static && !s.def.fighter && !s.def.shell && s.weapons.length && !s.broken && !s.convoy;

// ---------------------------------------------------------------- what each wave is made of
const value = (p, comp) => { const D = factionDefs(K.BLOCS[p]); return Object.entries(comp).reduce((a, [t, n]) => a + n * ((D[t] || DEFS[t]).value || 50), 0); };
// the share of what is left to spend that each hull may take, biggest first, and how many of it at most
const SHARE = { moonbreaker: [.4, 1], dread: [.45, 4], torch: [.35, 5], destroyer: [.45, 6], raider: [.4, 5], frigate: [.75, 8], corsair: [1, 6], corvette: [1, 6] };
// wave n (from 1) of a power, when the first is worth `first`: the same every time, so the setup screen can show it
export function waveComp(p, hulls, first, n) {
  const D = factionDefs(K.BLOCS[p]); let left = first * Math.pow(GROW, n - 1), room = 20; const comp = {};
  for (const t of Object.keys(SHARE)) { if (!hulls.includes(t)) continue; const v = (D[t] || DEFS[t]).value || 50, [k, cap] = SHARE[t], c = Math.min(cap, room, Math.floor(left * k / v)); if (c > 0) { comp[t] = c; left -= c * v; room -= c; } }
  if (!Object.keys(comp).length) comp[hulls.includes('corsair') ? 'corsair' : 'corvette'] = 2;
  return comp;
}

// ---------------------------------------------------------------- the battle
let Z = null; // { B, type, ... } while such a battle is fought
export const on = () => !!Z;
export const isWaves = () => !!Z && Z.type === 'waves';
export function reset() { Z = null; }
const note = (t, c) => TC.note(t, NOTE[c] || NOTE.gold);

// before the deployment: where everybody stands
export function setup(B, ang) {
  Z = null; const cf = B.cf; if (!cf.type || cf.type === 'fleet') return;
  Z = { B, type: cf.type, ang, wave: 1, of: cf.waves || 0, held: 0, engT: null, next: null, tick: 0, esc: new Set() };
  if (Z.type === 'convoy') layConvoy();
}
function layConvoy() {
  const { B, ang } = Z, b = bodyOf(B.bw), ux = Math.cos(ang), uy = Math.sin(ang), D = b.r + CONVOY_D, face = ang + Math.PI;
  relocate(0, b.x + ux * (D - 2500), b.y + uy * (D - 2500), face); // the escort leads the convoy
  // the raiders lie off the middle of the course: the first fleet on one flank, the second on the other, a third astern
  const mx = b.x + ux * D * .72, my = b.y + uy * D * .72, side = Math.random() < .5 ? 1 : -1; Z.side = side; let i = 0;
  for (const f of new Set([...B.fleetOf.values()].filter(f => B.teamOf(f.owner) === 1))) {
    const L = S.ships.filter(s => s.team === 1 && f.ships.includes(s.campRef)); if (!L.length) continue;
    const a = ang + [1.35 * side, -1.35 * side, .25 * side][i++ % 3], x = mx + Math.cos(a) * RAID_D, y = my + Math.sin(a) * RAID_D;
    relocate(1, x, y, Math.atan2(my - y, mx - x), L);
  }
}
// after ops.js has been set up: the transports, and what is asked of us
export function objectives0() {
  if (!Z) return; const { B, ang } = Z, b = bodyOf(B.bw);
  if (Z.type === 'convoy') { const n = B.cf.transports || 6; Z.need = Math.ceil(n / 2); OPS.escort(b, ang, b.r + CONVOY_D, n, Z.need); }
}
// ways to begin for an escort (battle.js approaches)
export const deployments = () => Z && Z.type === 'convoy' ? [['close', 'With the convoy', 'Just ahead of the transports, between them and the world.', true], ['flank', 'Out on the threatened flank', 'Between the convoy and the nearest raiders. Fewer of them get by, and the other side is open.', true], ['van', 'Well ahead', 'Clear the course before the convoy comes up. The transports are alone until you turn back.', true]] : null;
export function deploy(k, L) {
  if (!Z || Z.type !== 'convoy') return false; const { B, ang, side } = Z, b = bodyOf(B.bw), D = b.r + CONVOY_D; Z.stand = k;
  if (k === 'close') return true; // where battle.js has just put them back
  const a = ang + (k === 'flank' ? 1.35 * side : Math.PI), r = k === 'flank' ? 9000 : 16000;
  relocate(0, b.x + Math.cos(ang) * D + Math.cos(a) * r, b.y + Math.sin(ang) * D + Math.sin(a) * r, k === 'flank' ? a : ang + Math.PI, L); return true;
}
export function begin() { if (Z && Z.type === 'convoy') escort(); }

// ---------------------------------------------------------------- keeping station on the convoy
// Groups (and loose ships) told to escort move with the transports, and fight what comes within reach. Any other order
// from the player takes a group off the escort; the chip on the objectives strip puts everybody back
const leaders = () => { const L = []; for (const g of groupList()) if (g.flag && g.flag.team === 0 && live(g.flag)) L.push(g.flag); for (const s of S.ships) if (s.team === 0 && fighting(s) && (!s.group || s.detached) && !L.includes(s)) L.push(s); return L; };
const convoy = () => OPS.OP.convoy.filter(s => !s.done && live(s) && s.team === 0);
export function escort() { if (!Z || Z.type !== 'convoy') return; Z.esc = new Set(leaders()); for (const s of Z.esc) { s.order = { type: 'amove', x: s.x, y: s.y, esc: true }; s.pend = null; } escortTick(); }
function escortTick() {
  const T = convoy(); if (!T.length) { for (const s of Z.esc) if (s.order.esc) s.order = { type: 'idle', x: s.x, y: s.y }; Z.esc.clear(); return; }
  for (const g of groupList()) if (g.flag && g.flag.team === 0 && live(g.flag) && !Z.esc.has(g.flag) && [...Z.esc].some(s => !live(s) && s.group === g)) { Z.esc.add(g.flag); g.flag.order = { type: 'amove', x: g.flag.x, y: g.flag.y, esc: true }; } // the flagship is lost: the next one takes her place
  for (const s of [...Z.esc]) if (!live(s) || s.broken || !s.order.esc) Z.esc.delete(s);
  const b = bodyOf(Z.B.bw), cx = T.reduce((a, s) => a + s.x, 0) / T.length, cy = T.reduce((a, s) => a + s.y, 0) / T.length, d = hyp(b.x - cx, b.y - cy) || 1, ux = (b.x - cx) / d, uy = (b.y - cy) / d;
  let i = 0; for (const s of Z.esc) { const lat = (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 2200, ahead = (s.x - cx) * ux + (s.y - cy) * uy; i++; // a place well ahead, so she never gets there: how fast she goes keeps her with them
    s.order.x = cx + ux * 9000 - uy * lat; s.order.y = cy + uy * 9000 + ux * lat; s.order.cruise = ahead < 500 ? undefined : ahead > 3500 ? CONVOY_V * .5 : CONVOY_V; }
}
// the fight moves with the convoy, so the view does too, unless it is following a ship or looking somewhere else
export function ride() {
  if (!Z || Z.type !== 'convoy') return; const T = convoy(); if (!T.length) { Z.at = null; return; }
  const x = T.reduce((a, s) => a + s.x, 0) / T.length, y = T.reduce((a, s) => a + s.y, 0) / T.length, p = Z.at; Z.at = { x, y, n: T.length };
  if (p && p.n === T.length && !S.follow && !S.conn && !Z.B.camAuto && !TC.T.glide && hyp(S.cam.x - x, S.cam.y - y) < 18000) { S.cam.x += x - p.x; S.cam.y += y - p.y; }
}
// part of the raiders go for the transports whatever the escort does: the quickest of them, and more on Hard
export function ai() {
  if (!Z || Z.type !== 'convoy') return; const T = convoy(); if (!T.length) return;
  const mine = S.ships.filter(s => s.team === 1 && fighting(s)), guards = S.ships.filter(s => s.team === 0 && fighting(s)).length;
  const want = guards ? Math.max(1, Math.round(mine.length * [.25, .4, .5][C.difficulty ?? 1])) : mine.length;
  Z.wolves = (Z.wolves || []).filter(s => mine.includes(s));
  for (const s of mine.filter(s => !Z.wolves.includes(s)).sort((a, b) => (a.def.cmd ? 1 : 0) - (b.def.cmd ? 1 : 0) || b.def.cruise - a.def.cruise)) { if (Z.wolves.length >= want) break; Z.wolves.push(s); }
  for (const s of Z.wolves) { if (s.order.back) continue; const t = s.prey && T.includes(s.prey) ? s.prey : T.slice().sort((a, b) => hyp(a.x - s.x, a.y - s.y) - hyp(b.x - s.x, b.y - s.y))[0];
    s.prey = t; if (s.order.type !== 'attack' || s.order.t !== t) s.order = { type: 'attack', t }; s.engage = t; }
}

// ---------------------------------------------------------------- waves
const DOCS = ['steady', 'reckless', 'patient', 'cunning', 'onslaught'];
const OFFS = [0, .8, -.8, 1.4, -1.4, .4, -.4];
const compass = off => Math.abs(off) < .2 ? 'from the same side' : `from our ${off > 0 ? 'right' : 'left'} flank`;
export function nextWave() { if (Z && Z.next != null) Z.next = S.time; }
function sendWave() {
  const { B, ang } = Z, cf = B.cf, b = bodyOf(B.bw); Z.wave++; Z.next = null; Z.engT = null;
  // what is left of the last wave: what was running has got away, and what was still fighting fights on with the new one
  const gone = new Set(S.ships.filter(s => s.team === 1 && !s.dead && !s.def.static && (s.broken || (s.def.fighter && (!s.carrier || s.carrier.dead || s.carrier.broken || s.carrier.offField))))); for (const s of gone) s.offField = true;
  if (gone.size) { S.ships = S.ships.filter(s => !gone.has(s)); S.selection = S.selection.filter(s => !gone.has(s)); if (gone.has(S.inspect)) S.inspect = null; }
  S.cmdrs = S.cmdrs.filter(c => c.team !== 1 || c.state === 'captured' || c.heldBy != null || (c.state === 'aboard' && fighting(c.ship)));
  const f = K.fleet(B.foe, cf.world, cf.waveComp(Z.wave), `Wave ${Z.wave}`), last = Z.of && Z.wave === Z.of;
  // a known name leads every third wave and the last; the rest have an officer of the line
  const lore = last || Z.wave % 3 === 0 ? C.cmdrs.filter(c => c.owner === B.foe && c.lore && c.state === 'pool').sort((a, x) => x.rank - a.rank)[0] : null, c = lore || CM.makeCmdr(B.foe, { rank: Math.min(3, Math.floor(Z.wave / 2)) });
  CM.assign(c, f);
  let a = ang + OFFS[(Z.wave - 1) % OFFS.length], at = t => ({ x: b.x + Math.cos(t) * (b.r + WAVE_D), y: b.y + Math.sin(t) * (b.r + WAVE_D) }), p = at(a);
  if (BODIES.some(o => o !== b && o.r && hyp(o.x - p.x, o.y - p.y) < o.r + 6000)) p = at(a = ang); // never inside a neighbour
  const D = K.defsOf(B.foe), n = f.ships.length, cols = Math.max(3, Math.ceil(Math.sqrt(n * 1.5))), sp = Math.max(300, ...f.ships.map(r => (D[r.t].r || 20) * 3.2)), ux = Math.cos(a), uy = Math.sin(a), L = [];
  f.ships.forEach((r, i) => { const cx = (i % cols - (cols - 1) / 2) * sp, cy = Math.floor(i / cols) * sp, s = makeShip(r.t, 1, p.x - uy * cx + ux * cy, p.y + ux * cx + uy * cy, a + Math.PI);
    s.vis = [true, true, true]; s.campRef = r; if (s.def.cmd) s.title = r.name = shipName(S.fac[1]); B.fleetOf.set(r, f); B.out.ships.push(s); L.push(s); SNS.SN.ghosts[0].set(s.id, { x: s.x, y: s.y, t: S.time, s, rep: true }); });
  const flag = L.filter(s => s.def.cmd).sort((x, y) => (y.def.value || 0) - (x.def.value || 0))[0];
  if (flag) { const T = CM.effTalents(c); c.grantT = T.filter(t => !c.talents.includes(t));
    const t = { id: 100 + B.out.tac.length, team: 1, name: c.name, caste: c.colour, title: c.title, traits: T.filter(x => ['helm', 'gunnery', 'discipline', 'breacher', 'inspiring', 'peerless'].includes(x)), state: 'aboard', ship: flag, renown: 0, rank: Math.min(3, c.rank), timer: 0, kills: 0, heldBy: null, camp: c }; S.cmdrs.push(t); flag.cmdr = t; B.out.tac.push(t); }
  // a fresh enemy: its own nerve, its own commander and its own plan
  const M = MO.M; M.rout[1] = null; M.shockV[1] = 0; M.peak[1] = 0; M.mor[1] = 100; M.lead = flag ? flag.cmdr : null; M.doc = MO.doctrineOf(c.name); if (M.doc === 'steady') M.doc = DOCS[(Z.wave - 1) % DOCS.length];
  S.fireLong[1] = null; EA.reset(EA.plan().ctx); EA.plan().dark = true; /* no long silent crawl in: they are in a hurry */ TC.T.gap = WAVE_D; B.seenV = null; TC.T.ffOff = false; TC.T.stallG = TC.T.stallM = null; TC.T.stallT = S.time; TC.T.foe0 = L.reduce((q, s) => q + (s.def.value || 50), 0);
  const who = `${n} ships${flag ? ` under ${c.name}` : ''}, ${compass(a - ang)}`;
  note(`Wave ${Z.wave}${Z.of ? ' of ' + Z.of : ''}: ${who}`, 'bad'); if (S.hooks && S.hooks.banner) S.hooks.banner('bad', last ? 'The last wave' : `Wave ${Z.wave}`, flag ? c.name : `${n} ships`, who.charAt(0).toUpperCase() + who.slice(1));
  B.refresh();
}
// a second of the lull: magazines, plating, shot-away guns and crews, a fortieth of what the whole lull gives
function mendTick() {
  for (const s of S.ships) { if (s.team !== 0 || s.def.static || s.def.shell || s.dead || s.derelict || s.surrendered) continue;
    for (const w of s.weapons) { if (!w.def.nuke) w.ammo = Math.min(w.mag, w.ammo + w.mag * .8 / LULL); if (w.dm > 0) { w.dm = Math.max(0, w.dm - 1 / LULL); if (w.out && w.dm <= .5) w.out = false; } }
    s.hp = Math.min(s.def.hp, s.hp + s.def.hp * .25 / LULL); if (s.def.crew) s.crew = Math.min(s.def.crew, s.crew + s.def.crew * .2 / LULL); s.fuel = Math.min(1, s.fuel + 1 / LULL);
    if (s.sub) for (const k in s.sub) s.sub[k] = Math.min(1, s.sub[k] + .5 / LULL); }
}
function lull() {
  Z.held++; Z.next = S.time + LULL; Z.engT = null; MO.shock(0, -12, `Wave ${Z.wave} beaten`);
  // crews that had run come back while there is nobody to run from, and the hangars fill their empty bays
  for (const s of S.ships) { if (s.team !== 0 || s.dead) continue; if (s.broken) { s.broken = s.orderly = false; s.waver = 0; s.loy = Math.max(s.loy, .55); s.detached = false; s.order = { type: 'idle', x: s.x, y: s.y }; }
    if (s.h && s.def.hangar) for (const k of ['ripwing', 'starshell', 'boarder']) { const full = s.def.hangar[k] || 0, out = S.ships.filter(f => f.carrier === s && f.type === k && !f.dead).length; s.h[k] = Math.max(s.h[k] || 0, Math.min(full - out, (s.h[k] || 0) + Math.ceil(full * .5))); } }
  TC.ffStop(); TC.T.ffOff = true; // the clock runs true while they mend
  const txt = `Wave ${Z.wave} is beaten. ${LULL} seconds to mend and rearm before the next`; note(txt, 'good'); if (S.hooks && S.hooks.banner) S.hooks.banner('gold', `Wave ${Z.wave} beaten`, `${LULL} seconds`, 'Damage control and magazines: then the next, a third stronger');
}

// how it stands, asked every frame: a result once it is decided. armed(t): has side t a warship left, reserves and all
export function check(armed) {
  const { B } = Z, nm = bodyOf(B.cf.world).name, foe = S.ships.some(s => s.team === 1 && fighting(s)), sec = S.time >= Z.tick; if (sec) Z.tick = S.time + 1;
  if (Z.type === 'waves') {
    if (!armed(0)) return { attWin: true, msg: `${nm} falls in wave ${Z.wave}` };
    if (Z.next != null) { TC.T.stallT = S.time; TC.T.stall = false; /* nobody closes because nobody is there */ if (sec) mendTick(); if (S.time >= Z.next) sendWave(); return null; }
    if (!foe) { if (Z.of && Z.wave >= Z.of) { Z.held = Z.of; return { attWin: false, msg: `The last wave is broken: ${nm} holds` }; } lull(); return null; }
    if (Z.engT == null && TC.T.contact) Z.engT = S.time;
    if (Z.engT != null && S.time - Z.engT > PRESS && !(Z.of && Z.wave >= Z.of)) { note('They will not wait: the next wave comes in on top of this one', 'bad'); sendWave(); }
    return null;
  }
  const O = OPS.OP; if (sec) escortTick(); if (O.lost > (Z.lost || 0)) { MO.shock(0, 4 * (O.lost - (Z.lost || 0)), 'Transport lost'); Z.lost = O.lost; }
  const left = O.convoy.filter(s => !s.done).length;
  if (O.got + left < Z.need) return { attWin: true, msg: 'The convoy is lost' };
  if (!left) return { attWin: false, msg: `The convoy is in: ${O.got} of ${O.convoy.length} transports reach ${nm}` };
  if (!foe && !armed(1)) { runIn(); return { attWin: false, msg: `The raiders are beaten off: ${O.got} of ${O.convoy.length} transports reach ${nm}` }; }
  if (!armed(0) && O.got < Z.need) return { attWin: true, msg: 'The escort is gone, and the convoy with it' };
  return null;
}
// nobody is left to stop them: what still flies gets in
export function runIn() { if (!Z || Z.type !== 'convoy') return; const O = OPS.OP; for (const s of O.convoy) if (!s.done && live(s) && s.team === 0) { s.done = true; O.got++; } }

// ---------------------------------------------------------------- what the screens say
const mm = s => Math.floor(s / 60) + ':' + String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0');
export const title = nm => !Z ? null : Z.type === 'waves' ? `The defence of ${nm}` : `Convoy to ${nm}`;
export function goals(nm) {
  if (!Z) return null;
  return Z.type === 'waves' ? { win: [Z.of ? `Beat all ${Z.of} waves. Each is a third stronger than the last` : 'Hold as long as you can. Each wave is a third stronger than the last, and there is no last one', `Between waves you have ${LULL} seconds: hulls, guns and magazines are partly made good`], lose: ['Lose every armed ship', `Take longer than ${PRESS / 60} minutes over a wave, and the next comes in on top of it`] }
    : { win: [`Get ${Z.need} of the ${Z.B.cf.transports || 6} transports to ${nm}`, 'Or drive the raiders off the field'], lose: [`Lose ${(Z.B.cf.transports || 6) - Z.need + 1} transports`, 'Lose every armed ship'] };
}
export function chips(chip) {
  if (!Z) return;
  if (Z.type === 'waves') { chip(Z.next != null ? 'ok' : 'warn', `Wave ${Z.wave}${Z.of ? ' of ' + Z.of : ''}${Z.next != null ? ' beaten' : ''}`, `${Z.held} beaten so far`);
    if (Z.next != null) chip('go', `Next wave in ${mm(Z.next - S.time)} · call it now`, 'Call the next wave now. The ships stop mending when it comes', 'wave');
    else if (Z.engT != null && !(Z.of && Z.wave >= Z.of) && S.time - Z.engT > PRESS - 120) chip('warn', `The next wave comes anyway in ${mm(PRESS - S.time + Z.engT)}`, 'Finish this one before it does'); return; }
  const n = leaders().length, k = [...Z.esc].filter(s => s.order.esc).length; if (convoy().length) chip(k ? (k < n ? 'warn' : 'ok') : 'go', k >= n ? 'Escorting the convoy' : 'Return to the convoy', k >= n ? 'Your ships keep station on the transports and fight what comes within reach. Any other order takes them off it' : 'Bring every group back to the transports', k >= n ? null : 'escort');
}
export function clock() {
  if (!Z) return null;
  if (Z.type === 'waves') return Z.next != null ? { big: mm(Z.next - S.time), small: 'Mending and rearming', tip: 'Time until the next wave' } : { big: `${Z.wave}${Z.of ? '/' + Z.of : ''}`, small: Z.engT == null ? `Wave ${Z.wave} closing · ${Math.round(Math.min(999999, TC.T.gap || 0) / 1000)}k km` : `Fighting wave ${Z.wave}`, tip: 'The wave you are fighting' };
  const T = convoy(), b = bodyOf(Z.B.bw), d = T.length ? T.reduce((a, s) => a + hyp(s.x - b.x, s.y - b.y), 0) / T.length - b.r - 1000 : 0;
  return { big: mm(Math.max(0, d) / CONVOY_V), small: `Convoy ${Math.max(0, Math.round(d / 1000))}k km out`, tip: 'Time until the convoy arrives, at its present speed' };
}
// the result, for the report on the field and for the setup screen
export function outcome() {
  if (!Z) return null; const O = OPS.OP;
  return Z.type === 'waves' ? { type: 'waves', held: Z.held, of: Z.of, wave: Z.wave, text: Z.of && Z.held >= Z.of ? `All ${Z.of} waves beaten` : `${Z.held} wave${Z.held === 1 ? '' : 's'} beaten${Z.of ? ` of ${Z.of}` : ''}, and stopped by the ${ord(Z.wave)}` }
    : { type: 'convoy', got: O.got, of: O.convoy.length, need: Z.need, text: `${O.got} of ${O.convoy.length} transports got in` };
}
const ord = n => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
export { value as compValue };
