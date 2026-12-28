// Escape pods in a campaign or custom battle. A named commander, and a veteran crew, may get clear of a dying ship.
// The pod burns to a stop and drifts with its beacon lit, in plain sight of both fleets. Any warship that comes
// close takes it aboard; a ship that dies with someone aboard throws the pod clear again. When the fighting is over
// whoever holds the field gathers up the pods still adrift: their own are saved, the enemy's are prisoners.
import { S } from './state.js';
import { bodyOf } from './solar.js';
import { toast } from './ui.js';
import { sfx } from './audio.js';
import { isVet, crewOf, nameOf, cap } from './veterans.js';

const hyp = Math.hypot;
export const PICK_R = 900, PICK_T = 4; // km, and seconds alongside
export const R = { pods: [], done: false, t: 0, world: null, nid: 1 };

export function setup(world) { Object.assign(R, { pods: [], done: false, t: S.time, world, nid: 1 }); S.pods = R.pods; if (S.hooks) S.hooks.pods = eject; }
export function teardown() { R.pods = []; S.pods = null; }

const note = (t, c, x, y) => S.hooks && S.hooks.note && S.hooks.note(t, c, x, y);
const nm = s => s.title || s.def.name;
export const fits = s => s && !s.dead && !s.offField && !s.surrendered && !s.derelict && !s.broken && s.team < 2 && !s.def.static && !s.def.fighter && !s.def.shell && !s.def.boarder && !s.def.dropship && s.def.crew > 2 && !(s.emp > 0);
export const podName = p => p.c ? p.c.name : nameOf(p.crew);
export const loose = () => R.pods.filter(p => !p.ship && !p.lost);

// sim.js destroy() calls this for every hull that dies; c is her commander, if one got into a pod
function eject(s, c) {
  if (R.done) return;
  for (const p of R.pods) if (p.ship === s) { p.ship = null; p.by = null; p.prog = 0; throwClear(p, s); if (p.c) { p.c.state = 'pod'; p.c.heldBy = null; } note(`${cap(podName(p))}: adrift again, thrown clear of the ${nm(s)}`, 0xffd27a, s.x, s.y); }
  if (c && c.state === 'pod') { c.timer = 1e9; /* nobody comes back into this battle */ add(s, { c, team: c.team }); }
  const r = s.campRef; if (!r || s.team > 1 || s.team !== (s.team0 ?? s.team) || s.def.fighter || s.def.shell || s.def.static) return;
  const v = { ...r, rank: Math.max(r.rank || 0, s.rank || 0) }; if (!isVet(v) || s.killKind === 'nuke' || Math.random() > .7) return;
  add(s, { crew: crewOf(v, s.def.name, (s.crewBefore ?? s.crew) * .5), team: s.team, rec: r });
  if (!c) note(`${cap(nameOf(v.crewName ? v : { ship: nm(s) }))} got away from the ${nm(s)} in pods`, s.team === 0 ? 0xffd27a : 0xc8b890, s.x, s.y);
}
function add(s, o) { const p = Object.assign({ id: R.nid++, from: nm(s), x: 0, y: 0, vx: 0, vy: 0, a: Math.random() * 6.283, t0: S.time, ship: null, by: null, prog: 0, lost: false, fate: null }, o); throwClear(p, s); R.pods.push(p); }
function throwClear(p, s) { const a = Math.random() * 6.283, v = 110 + Math.random() * 60; p.x = s.x; p.y = s.y; p.vx = s.vx * .5 + Math.cos(a) * v; p.vy = s.vy * .5 + Math.sin(a) * v; p.a = Math.atan2(p.vy, p.vx); }

export function tick() {
  const dt = Math.min(1, S.time - R.t); R.t = S.time; if (R.done || dt <= 0 || !R.pods.length) return;
  const b = bodyOf(R.world), L = S.ships.filter(fits);
  for (const p of R.pods) {
    if (p.ship || p.lost) continue; const k = Math.exp(-.22 * dt); p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= k; p.vy *= k;
    if (b && b.r) { const d = hyp(p.x - b.x, p.y - b.y), m = b.r + 250; if (d < m) { const q = m / (d || 1); p.x = b.x + (p.x - b.x) * q; p.y = b.y + (p.y - b.y) * q; } } // a pod keeps enough fuel to stay out of the air
    let best = null, bd = 1e9; for (const s of L) { const d = hyp(s.x - p.x, s.y - p.y) - s.r; if (d < PICK_R && d < bd) { bd = d; best = s; } if (s.order && s.order.pod === p) { s.order.x = p.x; s.order.y = p.y; } }
    if (!best) { p.prog = Math.max(0, p.prog - dt * .5); if (!p.prog) p.by = null; continue; }
    if (p.by !== best) { if (!p.by || p.by.team !== best.team) p.prog = 0; p.by = best; }
    if ((p.prog += dt) >= PICK_T) aboard(p, best);
  }
}
function aboard(p, s) {
  p.ship = s; p.how = nm(s); const ours = p.team === 0, own = s.team === p.team, who = cap(podName(p));
  if (p.c) { p.c.state = own ? 'pod' : 'captured'; p.c.heldBy = own ? null : s.team; }
  for (const o of S.ships) if (o.order && o.order.pod === p) o.order = { type: 'idle', x: o.x, y: o.y };
  const good = own === ours, t = own ? `${who} ${p.c ? 'is' : 'are'} safe aboard ${ours ? 'the' : 'the enemy'} ${nm(s)}` : `${who} ${p.c ? 'is' : 'are'} taken by the ${nm(s)}`;
  note(t, good ? 0x9be8a8 : 0xff8a7a, p.x, p.y); if (p.c || ours) toast(t, good ? 'good' : 'bad', s, true);
  if (p.c && S.hooks && S.hooks.banner) S.hooks.banner(good ? 'gold' : 'bad', own ? 'Picked up' : 'Prisoner', p.c.name, own ? `safe aboard the ${nm(s)}, for as long as she lives` : ours ? `held aboard the ${nm(s)}: destroy her and the pod is thrown clear` : `our prisoner aboard the ${nm(s)}, for as long as she lives`);
  sfx('ack');
}
// a player's order: one ship goes to the pod. Escorts go before capital ships, near ones before far
export function send(p, ships) {
  let best = null, bv = 1e18; for (const s of ships || S.ships) { if (s.team !== 0 || s.ally || !fits(s) || s === (S.conn && S.conn.s)) continue; const v = hyp(s.x - p.x, s.y - p.y) / (s.def.cruise || 200) * (ships || !s.def.cmd ? 1 : 3); if (v < bv) { bv = v; best = s; } }
  if (!best) { toast('No ship can go for that pod', 'bad'); return null; }
  best.order = { type: 'move', x: p.x, y: p.y, pod: p }; best.pend = null; best.engage = null; best.detached = !!best.group;
  toast(`The ${nm(best)} goes for the pod: ${podName(p)}`, 'good', best); sfx('ack'); return best;
}
export const podAt = (x, y) => { let b = null, bd = Math.max(80, 16 / S.cam.z); for (const p of loose()) { const d = hyp(p.x - x, p.y - y); if (d < bd) { bd = d; b = p; } } return b; };

// it is over. hold: the side left holding the field, or null if nobody does (then each side finds its own)
export function settle(hold) {
  if (R.done) return; R.done = true;
  for (const p of R.pods) {
    if (p.lost) continue; const s = p.ship, by = s ? (s.surrendered || s.derelict ? hold ?? p.team : s.team) : hold ?? p.team;
    p.fate = by === p.team ? 'saved' : 'taken'; p.early = !!s && by === s.team;
    if (p.c) { p.c.state = by === p.team ? 'pod' : 'captured'; p.c.heldBy = by === p.team ? null : by; }
  }
}
export const podOf = c => R.pods.find(p => p.c === c && !p.lost) || null;
// one line for each pod, for the report
export const lines = () => R.pods.filter(p => p.fate).map(p => ({ name: podName(p), cmdr: !!p.c, ours: p.team === 0, saved: p.fate === 'saved', early: p.early, ship: p.early ? p.how : null, from: p.from }));
export function lineText(l) {
  const be = l.cmdr ? 'was' : 'were', who = (l.ours ? '' : 'Enemy: ') + (l.ours ? cap(l.name) : l.name);
  if (l.saved) return `${who} ${be} ${l.early ? `picked up by the ${l.ship} during the battle` : l.ours ? 'saved: we hold the field' : 'saved by their own side'}`;
  return `${who} ${be} taken prisoner${l.early ? ` by the ${l.ship}` : l.ours ? ': the enemy holds the field' : ': we hold the field'}`;
}
if (typeof window !== 'undefined') window.__RS = { R, send, settle, lines };
