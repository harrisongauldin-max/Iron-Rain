// The missile fight in numbers: what a salvo will do, told before it arrives and before it is fired, and what it did.
// A forecast is not a rule of thumb. It plays the salvo ahead, missile by missile, against the point defence that is
// really there (this ship's and that of every ship close enough to cover her), with the sim's own guidance, turret and
// shell numbers, several times over, and gives the average. So closing up, turning away or losing a mount changes it.
//
// Nothing here touches the battle: it reads ships and missiles, keeps its own copies and its own dice. The work is cut
// into slices of about a millisecond a frame. sim.js only marks how each missile ended (m.icpt shot down, m.struck a hull).
import { S } from './state.js';
import { angDiff, clamp } from './util.js';
import { sideOf, halfCap, bigHull, disabled, lead } from './sim.js';
import { losClear, grav } from './physics.js';

const hyp = Math.hypot, PI = Math.PI, V = 1150, COVER = 3000, NEAR = 2600, CAP = 90, RUNS = 8;
let seed = 1234567; const rnd = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 4294967296; }, ran = (a, b) => a + (b - a) * rnd();

// ---------------------------------------------------------------- playing a salvo ahead
const copyMis = (m, own) => ({ x: m.x, y: m.y, vx: m.vx, vy: m.vy, a: m.a, fuel: m.fuel, life: m.life, hp: m.hp, dmg: m.dmg, breach: m.breach, arm: m.arm, own, wait: 0, t: m.t });
// the missiles these ships' racks would put out now at t: [copies], each leaving its rack in turn, as launchMissile does it
export function rackful(ships, t) {
  const out = [];
  for (const s of ships) { if (s.dead || disabled(s) || s.cold) continue; const c = Math.cos(s.a), n = Math.sin(s.a), R = s.def.vr0 || s.r;
    for (const w of s.weapons) { const D = w.def; if (!ready(w, D) || (D.breach && !bigHull(t))) continue;
      const mx = s.x + (c * w.ox - n * w.oy) * R, my = s.y + (n * w.ox + c * w.oy) * R; if (hyp(t.x - mx, t.y - my) > D.range || !losClear(mx, my, t.x, t.y)) continue;
      const k = Math.min(D.salvo, Math.floor(w.ammo)), sd = w.oy > 0 ? 1 : w.oy < 0 ? -1 : 0;
      for (let i = 0; i < k; i++) { const a = s.a + (sd || (i % 2 ? 1 : -1)) * PI / 2; out.push({ x: mx, y: my, vx: s.vx + Math.cos(a) * 90, vy: s.vy + Math.sin(a) * 90, a, fuel: D.fuel, life: D.life, hp: D.hp || 7, dmg: D.dmg, breach: !!D.breach, arm: .35, own: true, wait: i * .16, t }); } } }
  return out;
}
const isRack = D => D.kind === 'missile' && !D.manual && !D.emp;
const ready = (w, D) => isRack(D) && !w.out && w.ammo >= 1 && w.cd <= .3 && !w.salvo;
export const rackWait = s => { let c = 1e9; for (const w of s.weapons) if (isRack(w.def) && !w.out && w.ammo >= 1) c = Math.min(c, w.cd); return c; };

function* play(T, mis) {
  const bodies = [], mounts = [], shots = [], hits = [], r = { down: 0, hits, wide: 0, first: 0, last: 0 };
  for (const o of S.ships) { if (o.team !== T.team || o.dead || o.docked || hyp(o.x - T.x, o.y - T.y) > COVER) continue;
    const b = { s: o, x: o.x, y: o.y, vx: o.vx, vy: o.vy, small: o.def.fighter || o.def.boarder, r: o.sh > 0 ? o.r * 1.25 : o.r * .85 }; bodies.push(b);
    if (disabled(o) || o.cold || o.darkT > S.time) continue; const c = Math.cos(o.a), n = Math.sin(o.a), R = o.def.vr0 || o.r;
    for (const w of o.weapons) { const D = w.def; if (!D.pd || w.out || !(w.ammo > 0 || o.def.static)) continue;
      mounts.push({ b, D, ox: (c * w.ox - n * w.oy) * R, oy: (n * w.ox + c * w.oy) * R, ang: w.ang, base: o.a + (w.dir || 0), cd: 0, scan: ran(0, .3), t: null, gf: (o.gf || 1) * (w.oy > .01 ? o.gS : w.oy < -.01 ? o.gP : ((o.gP ?? 1) + (o.gS ?? 1)) / 2 || 1) * (w.km || 1), spr: D.spread * (1 - .15 * (o.rank || 0)) * (o.lockT > S.time ? .35 : 1) }); } }
  const G = grav(T.x, T.y), gx = G.x / 60, gy = G.y / 60; // the pull here, on every missile alike; what it does to the ships is in their own acceleration
  for (const b of bodies) { const a = accel.get(b.s); b.ax = a && S.time - a.t < 1 ? a.x / 60 : 0; b.ay = a && S.time - a.t < 1 ? a.y / 60 : 0; }
  const L = mis.map(m => ({ ...m, wait: m.wait ? m.wait + ran(0, .04) : 0, a: m.wait || m.arm > .3 ? m.a + ran(-.3, .3) : m.a })), byShip = new Map(bodies.map(b => [b.s, b])), BT = byShip.get(T);
  let left = L.reduce((n, m) => n + (m.own ? 1 : 0), 0), t = 0, work = 0;
  const end = m => { m.dead = true; if (m.own) { left--; r.last = t; } };
  while (left > 0 && t < 24) {
    let dmin = 1e18; for (const m of L) if (!m.dead) dmin = Math.min(dmin, (m.x - BT.x) ** 2 + (m.y - BT.y) ** 2);
    const near = dmin < NEAR * NEAR, dt = 1 / 60; t += dt; // the sim's own step: a longer one flies the missiles too true, and none of them overshoots a small ship
    for (const b of bodies) { b.vx += b.ax; b.vy += b.ay; b.x += b.vx * dt; b.y += b.vy * dt; }
    if (near) for (const w of mounts) { const D = w.D, mx = w.b.x + w.ox, my = w.b.y + w.oy; w.cd -= dt * w.gf; w.scan -= dt;
      if (w.scan <= 0) { w.scan = ran(.22, .37); w.t = null; let bs = D.range * D.range; for (const m of L) { if (m.dead || m.wait > 0) continue; const d = (m.x - mx) ** 2 + (m.y - my) ** 2; if (d < bs) { bs = d; w.t = m; } } }
      const m = w.t, sl = D.turn * dt * w.gf; if (!m || m.dead || hyp(m.x - mx, m.y - my) > D.range * 1.08) { w.t = null; w.ang += clamp(angDiff(w.ang, w.base), -sl, sl); continue; } // with nothing to shoot at a turret swings back to its rest, and has to come round again
      const aim = lead(mx, my, w.b.vx, w.b.vy, m.x, m.y, m.vx, m.vy, D.speed); w.ang += clamp(angDiff(w.ang, aim), -sl, sl);
      if (w.cd <= 0 && Math.abs(angDiff(w.ang, aim)) < .08) { w.cd = D.reload * ran(.9, 1.1); const a = w.ang + ran(-w.spr, w.spr); shots.push({ x: mx, y: my, vx: w.b.vx + Math.cos(a) * D.speed, vy: w.b.vy + Math.sin(a) * D.speed, life: D.life, dmg: D.dmg }); } }
    for (let i = shots.length - 1; i >= 0; i--) { const p = shots[i], dx = p.vx * dt, dy = p.vy * dt; let gone = (p.life -= dt) <= 0;
      if (!gone) for (const m of L) { if (m.dead || m.wait > 0) continue; const ex = m.x - p.x, ey = m.y - p.y; if (ex * ex + ey * ey > 2500) continue; const k = clamp((ex * dx + ey * dy) / (dx * dx + dy * dy), 0, 1), qx = ex - dx * k, qy = ey - dy * k; if (qx * qx + qy * qy < 121) { m.hp -= p.dmg; gone = true; if (m.hp <= 0) { if (m.own) r.down++; end(m); } break; } }
      if (gone) { shots[i] = shots[shots.length - 1]; shots.pop(); } else { p.x += dx; p.y += dy; } }
    for (const m of L) { if (m.dead) continue; if (m.wait > 0) { m.wait -= dt; continue; } m.life -= dt; m.arm -= dt; const g = byShip.get(m.t) || (m.own ? BT : null);
      if (g && m.fuel > 0 && m.arm < .2) { const rx = g.x - m.x, ry = g.y - m.y, d = hyp(rx, ry) || 1, ax = rx / d * V - (m.vx - g.vx), ay = ry / d * V - (m.vy - g.vy); m.a += clamp(angDiff(m.a, Math.atan2(ay, ax)), -5 * dt, 5 * dt); m.vx += Math.cos(m.a) * 640 * dt; m.vy += Math.sin(m.a) * 640 * dt; m.fuel -= dt; }
      m.vx += gx; m.vy += gy; m.x += m.vx * dt; m.y += m.vy * dt; if (m.life <= 0) { if (m.own) r.wide++; end(m); continue; }
      if (m.arm <= 0) for (const b of bodies) { if (m.breach && b.small) continue; const R = b.r + 10; if ((b.x - m.x) ** 2 + (b.y - m.y) ** 2 < R * R) { if (m.own) { if (b === BT) { if (!hits.length) r.first = t; hits.push([sideOf(T, T.x + m.x - b.x, T.y + m.y - b.y), m.breach && !bigHull(T) ? m.dmg * .25 : m.dmg, m.breach]); } else r.wide++; } end(m); break; } } }
    if ((work += near ? L.length + mounts.length + shots.length : L.length) > 1500) { work = 0; yield; }
  }
  return r;
}
// the hull she has left after these hits, as damage() takes them: the struck half of the shield first, then the hull
function hullAfter(T, hits, braced) {
  let P = T.shP ?? T.sh, St = T.shS ?? 0, hp = T.hp; const sk = T.shT > S.time ? .5 : 1;
  if (!T.sub) { P = T.sh; St = 0; } else if (Math.abs(P + St - T.sh) > .01) P = St = T.sh / 2;
  if (braced && T.sub) { const mv = braced > 0 ? Math.min(P * .6, Math.max(0, halfCap(T, 1) * 1.5 - St)) : Math.min(St * .6, Math.max(0, halfCap(T, -1) * 1.5 - P)); P -= braced * mv; St += braced * mv; }
  for (const [side, dmg, breach] of hits) { const q = T.sub && side > 0, have = q ? St : P, ab = Math.min(have, dmg * (breach ? .5 : 1) * sk); if (q) St -= ab; else P -= ab; hp -= dmg - ab / sk; }
  return clamp(hp / T.def.hp, 0, 1);
}

// how each ship's speed is changing, seen from one look to the next: a ship under way is not where a steady course puts her
const accel = new WeakMap();
function watch() { for (const s of S.ships) { if (s.dead || s.def.fighter) continue; const a = accel.get(s); if (!a) { accel.set(s, { vx: s.vx, vy: s.vy, t: S.time, x: 0, y: 0 }); continue; } const dt = S.time - a.t; if (dt >= 0 && dt < .1) continue; if (dt > 0 && dt < 1) { a.x = (s.vx - a.vx) / dt; a.y = (s.vy - a.vy) / dt; } else a.x = a.y = 0; a.vx = s.vx; a.vy = s.vy; a.t = S.time; } }

// ---------------------------------------------------------------- forecasts asked for, worked out a slice a frame
const jobs = new Map(); let turn = 0; // key -> { T, build, runs: [], gen, askT, f }
// ask for a forecast each time it is shown: the answer is the average of the last few runs, or null until the first is in
export function forecast(key, T, build) {
  let j = jobs.get(key); if (!j || j.T !== T) { j = { T, runs: [], gen: null, f: null }; jobs.set(key, j); }
  j.build = build; j.askT = performance.now(); return j.f;
}
function sum(j) {
  const R = j.runs, n = R.length, av = f => R.reduce((q, r) => q + f(r), 0) / n;
  j.f = { n: R[n - 1].n, down: av(r => r.down), hits: av(r => r.hits.length), wide: av(r => r.wide), eta: av(r => r.first || r.last), last: av(r => r.last), hull: av(r => r.hull), braced: av(r => r.braced), side: Math.sign(av(r => r.side)) || 1, at: S.time };
}
function run(j) {
  const mis = j.build(); if (!mis || !mis.some(m => m.own)) { j.gen = null; j.runs = []; j.f = null; return false; }
  const own = mis.filter(m => m.own), oth = mis.filter(m => !m.own).slice(0, Math.max(0, CAP - own.length)); j.n = own.length; j.gen = play(j.T, own.concat(oth)); return true;
}
function done(j, r) {
  const T = j.T; r.n = j.n; r.side = r.hits.reduce((q, h) => q + h[0], 0); r.hull = hullAfter(T, r.hits, 0);
  r.braced = T.sub && !(T.braceT > S.time) ? hullAfter(T, r.hits, r.side >= 0 ? 1 : -1) : r.hull;
  if (j.runs.length && j.runs[j.runs.length - 1].n !== r.n) j.runs = []; // the salvo changed: the older runs no longer speak for it
  j.runs.push(r); if (j.runs.length > RUNS) j.runs.shift(); sum(j); j.gen = null;
}
function work(ms) {
  const t0 = performance.now(); for (const [k, j] of jobs) if (t0 - j.askT > 1500 || j.T.dead) jobs.delete(k);
  const L = [...jobs.values()]; let idle = 0;
  while (L.length && idle < L.length && performance.now() - t0 < ms) { const j = L[turn % L.length]; if (!j.gen && !run(j)) { turn++; idle++; continue; } idle = 0; const x = j.gen.next(); if (x.done) { done(j, x.value); turn++; } }
}
// for the tests: a forecast at once, not over several frames
export function forecastNow(T, mis, runs = RUNS) { const j = { T, runs: [], build: () => mis }; for (let i = 0; i < runs; i++) { if (!run(j)) return null; let x; do x = j.gen.next(); while (!x.done); done(j, x.value); } return j.f; }

// ---------------------------------------------------------------- salvos in flight: gathered into waves, and counted as they end
let waves = [], seen = new WeakSet(), lastT = 0;
const pctOf = s => clamp(s.hp / s.def.hp, 0, 1);
function gather() {
  if (S.time < lastT - 1) { waves = []; jobs.clear(); } lastT = S.time; // another battle
  for (const m of S.missiles) { if (seen.has(m) || m.dead || !m.t || m.nuke || m.emp) continue; seen.add(m);
    let w = waves.find(w => w.T === m.t && w.team === m.team && S.time - w.t0 < 4); if (!w) waves.push(w = { T: m.t, team: m.team, t0: S.time, L: [], hull0: pctOf(m.t), n: 0, down: 0, hits: 0, wide: 0, mine: 0, end: 0 });
    w.L.push(m); w.n++; if (m.src && m.src.team === 0 && m.src.volT + 2 > S.time) w.mine++; }
  for (const w of waves) { if (w.end) continue; w.L = w.L.filter(m => { if (!m.dead) return true; if (m.icpt) w.down++; else if (m.struck === w.T) w.hits++; else w.wide++; return false; }); if (!w.L.length && S.time - w.t0 > 1.5) { w.end = S.time; w.hull1 = w.T.dead ? 0 : pctOf(w.T); } }
  waves = waves.filter(w => !w.end || S.time - w.end < 7);
}
// what is coming at a ship: the first wave still in flight, with its forecast, and how many are behind it
export function incoming(T) {
  const L = waves.filter(w => w.T === T && w.team !== T.team && !w.end); if (!L.length) return null;
  const w = L[0], f = forecast('in' + T.id, T, () => { const out = []; for (const m of S.missiles) if (!m.dead && m.team !== T.team && m.t && !m.nuke && !m.emp && hyp(m.t.x - T.x, m.t.y - T.y) < COVER) out.push(copyMis(m, w.L.includes(m))); return out; });
  const lk = f ? w.L.length / Math.max(1, f.n) : 1; // missiles that ended since the last run are counted already
  let near = 1e9; for (const m of w.L) near = Math.min(near, hyp(m.x - T.x, m.y - T.y) / Math.max(200, hyp(m.vx - T.vx, m.vy - T.vy)));
  const n = w.n, down = f ? Math.min(n - w.hits, Math.round(w.down + f.down * lk)) : null, wide = f ? Math.min(n - w.hits - down, Math.round(w.wide + f.wide * lk)) : 0;
  return { n, down, wide, hits: f ? n - down - wide : null, eta: f && !w.hits ? Math.max(0, f.eta - (S.time - f.at)) : near, hull: pctOf(T), after: f ? f.hull : null, braced: f ? f.braced : null, behind: L.slice(1).reduce((q, x) => q + x.n, 0) };
}
// the last salvo that ended: at this ship, or fired at the enemy on the player's word
export const ended = T => waves.filter(w => w.end && w.T === T && w.team !== 0 && w.n > 1).pop() || null;
export const endedOurs = () => waves.filter(w => w.end && w.mine > 0).pop() || null;
// what these ships' racks would do to t if fired now
export const shot = (key, ships, t) => forecast(key, t, () => { const L = rackful(ships, t); if (L.length) for (const m of S.missiles) if (!m.dead && m.team !== t.team && m.t && hyp(m.t.x - t.x, m.t.y - t.y) < COVER) L.push(copyMis(m, false)); return L; });
export function tick() { if (S.mode !== 'battle') { if (waves.length) { waves = []; jobs.clear(); } return; } watch(); gather(); work(1.4); }
