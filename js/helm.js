// Taking the helm: in a battle the player flies one ship by hand, from a camera low behind her.
// The pointer is where the nose goes, the wheel (or W and S) is the drive, the left button is the guns. She keeps her way
// when the drive is cut, so to stop or to turn back she has to turn over and burn. Point defence works itself. The rest
// of the fleet fights on under its own orders, and a group whose flagship is flown follows her.
//
// This module owns S.conn while a ship is flown: { s, thr, want, t, fire, volley, on }. sim.js reads it in three places
// (connDrive, applyThrust, pickTarget), camUpdate hands it the camera, and battle.js puts the button on the order card.
import { S } from './state.js';
import { FOV, TANH, setView, projectTo } from './cam.js';
import { angDiff, clamp } from './util.js';
import { setIdle, shMax } from './sim.js';
import { toast, forceUI } from './ui.js';
import { sfx } from './audio.js';
import * as TC from './tactics.js';
import * as SV from './salvo.js';

const hyp = Math.hypot, PI = Math.PI;
const LENS = 50, EL = 14 * PI / 180;        // a wider lens than the fleet view, fourteen degrees above the plane
const DEAD = .03;                           // rad: a pointer this close to the middle is "straight ahead"
const Q = { x: 0, y: 0, k: 0, ok: false };
let el = null, hudT = 0;

export const flying = () => !!S.conn;
// the ship an order to take the helm means: the one selected, or the flagship of the one group selected
export function candidate() {
  const L = S.selection.filter(s => can(s) && !(s.emp > 0)); if (L.length === 1) return L[0];
  const g = L[0] && L[0].group; return g && can(g.flag) && !(g.flag.emp > 0) && L.every(s => s.group === g) ? g.flag : null;
}
const can = s => !!s && s.team === 0 && !s.dead && !s.ally && !s.offField && !s.docked && !s.broken && !s.def.static && !s.def.fighter && !s.def.shell && !s.def.boarder && !s.derelict && !s.surrendered;

export function take(s = candidate()) {
  if (S.mode !== 'battle' || S.conn) return false;
  if (!s) { toast('Select one ship, or one group, to take the helm (Z)', 'bad'); sfx('deny'); return false; }
  const M = S.mouse;
  S.conn = { s, thr: clamp(s.throttle || 0, 0, 1), want: s.a, look: s.a, hold: s.a, mx: M.x, my: M.y, flip: false, t: null, lock: false, fire: false, rmb: false, volley: -1, on: true, turn: 0,
    back: { x: S.cam.x, y: S.cam.y, z: S.cam.z }, el: EL, zoom: 1, cam: camTick };
  S.dirShot = null; TC.T.glide = null; S.selection = [s]; S.inspect = null; S.amode = S.nmode = false; S.tmode = null;
  document.body.classList.add('conn'); build(); forceUI(); sfx('ack');
  toast(`You have the helm of ${name(s)} · Z gives her back`, 'good');
  return true;
}
export function give(why) {
  const c = S.conn; if (!c) return; S.conn = null; const s = c.s;
  if (!s.dead && s.order && s.order.type === 'idle') setIdle(s); // she holds where she is now, not where she was when the helm was taken
  S.follow = null; S.cam.x = s.x; S.cam.y = s.y; S.cam.z = c.back.z;
  document.body.classList.remove('conn', 'connall'); if (el) el.classList.add('hide');
  if (why !== undefined && why !== null) toast(why, 'bad', s.dead ? null : s); else if (why === undefined) toast(`${name(s)}'s captain has the helm`, '');
  forceUI();
}
const name = s => s.title || 'the ' + s.def.name;

// ---------------------------------------------------------------- the camera, once a frame (input.js camUpdate)
function camTick(dt) {
  const c = S.conn, s = c.s, M = S.mouse;
  if (S.mode !== 'battle' || S.gameState !== 'play') { give(null); return; }
  if (!can(s)) { give(s.dead ? `${name(s)} is lost` : s.broken ? 'Her crew has broken: you have lost the helm' : 'She no longer answers the helm'); return; }
  c.on = !TC.T.ff && !(s.emp > 0); // an EMP leaves her drifting until it wears off; through the closing speed her captain flies her
  // where the pointer is, as an angle off the middle of the view
  let off = M.out ? 0 : Math.atan((M.x - S.W / 2) / (S.H / 2) * TANH); off = Math.abs(off) < DEAD ? 0 : off - Math.sign(off) * DEAD;
  if (c.hold != null && !c.rmb && (hyp(M.x - c.mx, M.y - c.my) > 24 || c.turn)) { c.hold = null; c.flip = false; }
  if (!c.on) { c.want = s.a; c.look += angDiff(c.look, s.a) * (1 - Math.exp(-2.5 * dt)); }
  else if (c.rmb) { c.look += off * 1.8 * dt; c.want = c.hold; }          // looking round: the nose stays where it was
  else {
    if (c.flip) c.hold = Math.atan2(-s.vy, -s.vx);
    c.want = c.hold != null ? c.hold : c.turn ? s.a + c.turn * .6 : c.look + off;
    c.look += angDiff(c.look, s.a) * (1 - Math.exp(-2.5 * dt));
  }
  aim(c, s, c.look + (c.hold != null && !c.rmb ? 0 : off));
  // behind her and a little above, looking past her: she sits in the lower part of the frame
  const vr = s.def.vr0 ? s.def.vr0 * (S.hullX || 30) / 30 : s.r, d = Math.max(30, vr * 5.4) * c.zoom, ux = Math.cos(c.look), uy = Math.sin(c.look), ah = d * .2;
  S.follow = { x: s.x + ux * ah, y: s.y + uy * ah, title: 'THE HELM', shot: { fov: LENS } }; S.followW = null; S.dirShot = null; TC.T.glide = null;
  S.cam.x = S.follow.x; S.cam.y = S.follow.y; S.cam.z = S.H / (2 * TANH * d); setView(c.el, c.look + PI / 2);
  draw(c, s); if ((hudT -= dt) <= 0) { hudT = .1; hud(c, s); }
}
// what the guns are laid on: the enemy nearest the middle of the player's aim, unless one is locked with Tab
const foes = s => S.ships.filter(o => o.team === 1 && !o.dead && !o.surrendered && !o.derelict && !o.docked && o.vis[0] && !o.def.shell && !o.def.boarder && hyp(o.x - s.x, o.y - s.y) < 30000);
function aim(c, s, h) {
  if (c.t && (c.t.dead || c.t.team !== 1 || c.t.surrendered || !c.t.vis[0])) { c.t = null; c.lock = false; }
  if (c.lock) return;
  let best = null, bs = .5; for (const o of foes(s)) { const a = Math.abs(angDiff(h, Math.atan2(o.y - s.y, o.x - s.x))), sc = a + (o.def.fighter ? .15 : 0) + hyp(o.x - s.x, o.y - s.y) / 3e5 - (o === c.t ? .03 : 0); if (a < .45 && sc < bs) { bs = sc; best = o; } }
  c.t = best;
}
function next(c) {
  const s = c.s, L = foes(s).filter(o => !o.def.fighter).sort((a, b) => hyp(a.x - s.x, a.y - s.y) - hyp(b.x - s.x, b.y - s.y)); if (!L.length) return;
  c.t = L[(L.indexOf(c.t) + 1) % L.length]; c.lock = true; sfx('sel');
}
// guns that would reach the target now, of all her guns; and whether a missile rack does
function bearing(s, t) {
  const r = { n: 0, of: 0, max: 0, msl: 0, mslR: 0, ammo: 0 }; const d = t ? hyp(t.x - s.x, t.y - s.y) : 1e18, h = t ? Math.atan2(t.y - s.y, t.x - s.x) : 0;
  for (const w of s.weapons) { const D = w.def; if (D.pd || D.manual || w.out) continue;
    if (D.kind === 'missile') { r.ammo += Math.floor(w.ammo); if (w.ammo >= 1) { r.mslR = Math.max(r.mslR, D.range); if (d < D.range) r.msl++; } continue; }
    const k = w.guns || 1; r.of += k; r.max = Math.max(r.max, D.range); if (w.ammo >= 1 && d < D.range && (D.arc >= PI || Math.abs(angDiff(s.a + w.dir, h)) < D.arc)) r.n += k; }
  return r;
}

// ---------------------------------------------------------------- the marks on the view and the panel
function build() {
  if (!el) { el = document.createElement('div'); el.id = 'conn';
    el.innerHTML = `<div class="cx ring"></div><div class="cx tgt"><span></span><div class="tdmg"></div></div><div class="cx way"><span></span></div>
      <div class="cwarn"></div><div class="cpan"><div class="cown"></div><div class="cthr"><i></i><b></b></div><div class="cdmg"></div><div class="cmain"><div class="cn"></div><div class="cst"></div></div>
      <div class="ckeys"><span><kbd>Mouse</kbd>nose</span><span><kbd>Wheel</kbd>drive</span><span><kbd>Left</kbd>guns</span><span><kbd>Right</kbd>look round</span><span><kbd>T</kbd>missiles</span><span><kbd>Shift+T</kbd>all racks</span><span><kbd>F</kbd>close up</span><span><kbd>Tab</kbd>next target</span><span><kbd>R</kbd>turn over</span><span><kbd>X</kbd>cut the drive</span><span><kbd>B</kbd>brace</span><span><kbd>M</kbd>map and bars</span><span><kbd>Z</kbd>give her back</span></div></div>`;
    document.body.appendChild(el); }
  el.classList.remove('hide'); hudT = 0; el.classList.add('keys'); setTimeout(() => { if (el) el.classList.remove('keys'); }, 14000); // the keys show at first, and with M after that
}
const put = (e, x, y, ok) => { e.style.display = ok ? 'block' : 'none'; if (ok) e.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`; };
function draw(c, s) {
  const [ring, tgt, way] = el.querySelectorAll('.cx'), M = S.mouse; let tx = -1e6;
  // she steers in the plane only, so the ring rides on the horizon, where the enemy is, and the pointer's height does not matter
  projectTo(Q, s.x + Math.cos(c.look) * 2e4, s.y + Math.sin(c.look) * 2e4); put(ring, M.x, Q.ok ? Q.y : M.y, c.on && !M.out); ring.classList.toggle('fire', c.fire);
  if (c.t) { projectTo(Q, c.t.x, c.t.y); tx = Q.x; put(tgt, Q.x, Q.y, Q.ok); tgt.classList.toggle('lock', c.lock); } else tgt.style.display = 'none';
  // where she is really going: the mark sits on the horizon of the plane, along her way
  const v = hyp(s.vx, s.vy); if (v > 12) { projectTo(Q, s.x + s.vx / v * 20000, s.y + s.vy / v * 20000); put(way, Q.x, Q.y, Q.ok); way.classList.toggle('mute', Math.abs(Q.x - M.x) < 90 || (c.t && Q.ok && tgt.style.display !== 'none' && Math.abs(Q.x - tx) < 190)); } else way.style.display = 'none';
}
const set = (e, h) => { if (e._h !== h) { e._h = h; e.innerHTML = h; } }, km = d => Math.round(d).toLocaleString('en-US') + ' km', pct = v => Math.round(clamp(v, 0, 1) * 100) + '%';
function hud(c, s) {
  const t = c.t, b = bearing(s, t), v = hyp(s.vx, s.vy), mx = shMax(s);
  el.querySelector('.cthr i').style.height = pct(c.thr); set(el.querySelector('.cthr b'), pct(c.thr));
  set(el.querySelector('.cn'), `${s.title || s.def.name}<em>${Math.round(v)} km/s</em>`);
  set(el.querySelector('.cst'), `<span>Hull <b>${pct(s.hp / s.def.hp)}</b></span><span>Shields <b>${mx > 0 ? pct(s.sh / mx) : 'down'}</b></span><span>He-3 <b>${pct(s.fuel)}</b></span>${b.mslR || b.ammo ? `<span>Missiles <b>${b.ammo}</b></span>` : ''}`
    + `<div>${s.emp > 0 ? `EMP: her systems are down for ${Math.ceil(s.emp)} s` : !c.on ? 'Closing speed: her captain flies until the enemy is in reach (Shift+X to stop it)' : s.driftT > S.time ? `Her drive is out: adrift for ${Math.ceil(s.driftT - S.time)} s` : c.flip ? 'Turning over: burn to lose way' : !t ? 'No target ahead' : b.n ? `${b.n} of ${b.of} guns bear` : b.of ? `Guns reach ${km(b.max)}` : ''}</div>`);
  if (t) { const dx = t.x - s.x, dy = t.y - s.y, d = hyp(dx, dy) || 1, cl = -((t.vx - s.vx) * dx + (t.vy - s.vy) * dy) / d;
    set(el.querySelector('.tgt span'), `<b>${t.title || t.def.name}</b>${km(d)}<br>${cl >= 0 ? 'closing' : 'opening'} ${Math.round(Math.abs(cl))} km/s<br>hull ${pct(t.hp / t.def.hp)}${t.driftT > S.time ? '<br>adrift, her drive is out' : ''}`); el.querySelector('.tgt').classList.toggle('reach', b.n > 0); }
  set(el.querySelector('.cdmg'), plan(s, 84)); set(el.querySelector('.tdmg'), t && t.sub ? plan(t, 58) : '');
  set(el.querySelector('.way span'), 'her way');
  salvos(c, s, b);
}
// a ship seen from above, bow up, with what has been shot out of her in red: guns, drive bells, bridge, and the two halves of her shield
const tone = v => v <= 0 ? 'x' : v < .5 ? 'h' : 'k';
function plan(s, px) {
  const P = S.planOf && S.planOf(s); if (!P || !s.sub) return ''; const n = P.length - 1, x0 = P[0][0], x1 = P[n][0], w = Math.max(...P.map(p => p[1])), W = w + .22, T = x1 + .1, H = x1 - x0 + .3, f = v => v.toFixed(2);
  const L = P.map(([x, h]) => `${f(-h)},${f(-x)}`).concat(P.slice().reverse().map(([x, h]) => `${f(h)},${f(-x)}`)).join(' '), hf = x => { const i = clamp((x - x0) / (x1 - x0) * n, 0, n), a = Math.floor(i), b = Math.min(n, a + 1); return P[a][1] + (P[b][1] - P[a][1]) * (i - a); };
  const mx = shMax(s) / 2, arc = (v, sd) => mx > 0 ? `<path class="s" d="M${f(sd * w * .5)},${f(-x1 + .02)} Q${f(sd * (w + .28))},${f(-(x0 + x1) / 2)} ${f(sd * w * .5)},${f(-x0 - .02)}" style="opacity:${f(.12 + .88 * clamp(v / mx, 0, 1))}"/>` : '';
  const bells = P.bells.length ? P.bells : [0], N = bells.length, dark = s.driftT > S.time ? N : s.sub.eng > .8 ? 0 : Math.min(N - 1, Math.round((1 - s.sub.eng) * N)), sd = s.engSd || 1, off = new Set(bells.map((z, i) => [z * sd, i]).sort((a, b) => b[0] - a[0]).slice(0, dark).map(q => q[1])), eg = Math.min(.09, w * .8 / Math.sqrt(N));
  const guns = s.weapons.map(g => { if (g.def.turn === 0 || g.def.nuke) return ''; const x = clamp(g.ox, x0 + .08, x1 - .08), h = hf(x) * .8, y = clamp(g.oy, -h, h), r = g.def.pd ? .035 : .06, c = g.out ? 'x' : g.dm > .5 ? 'h' : 'k'; return g.def.kind === 'missile' ? `<rect class="${c}" x="${f(y - r)}" y="${f(-x - r)}" width="${f(r * 2)}" height="${f(r * 2)}"/>` : `<circle class="${c}" cx="${f(y)}" cy="${f(-x)}" r="${r}"/>`; }).join('');
  return `<svg viewBox="${f(-W)} ${f(-T)} ${f(W * 2)} ${f(H)}" style="height:${px}px;width:${Math.round(px * W * 2 / H)}px">${arc(s.shP, -1)}${arc(s.shS, 1)}<polygon points="${L}"/><path class="b ${tone(s.sub.bridge)}" d="M0,${f(-x1 * .55 - .07)}l.06,.12h-.12z"/>${bells.map((z, i) => `<rect class="${off.has(i) ? 'x' : 'e'}" x="${f(clamp(z, -w, w) - eg / 2)}" y="${f(-x0 + .02)}" width="${f(eg)}" height=".09"/>`).join('')}${guns}</svg>`;
}
// a gun shot away, said at once: hers, or the target's
export function mountOut(s, w) {
  const c = S.conn; if (!c || (s !== c.s && s !== c.t)) return; const D = w.def, side = w.oy > .05 ? 'starboard ' : w.oy < -.05 ? 'port ' : '';
  toast(`${s === c.s ? 'Our' : `${s.title || s.def.name}:`} ${side}${D.name.toLowerCase()} shot away`, s === c.s ? 'bad' : 'good', s);
}
// the missile fight in one line each: what is coming at her, what her own racks would do, and what the last salvo did
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`, hullTo = (a, b) => pct(b) === pct(a) ? 'shields hold' : `hull ${pct(a)} <i>&gt;</i> ${pct(b)}`;
const consort = s => S.ships.filter(o => o.team === 0 && !o.dead && !o.def.static && !o.def.fighter && !o.def.boarder && !o.def.shell && (o === s || (s.group ? o.group === s.group : hyp(o.x - s.x, o.y - s.y) < 6000)));
function salvos(c, s, b) {
  const w = el.querySelector('.cwarn'), I = SV.incoming(s), E = I ? null : SV.ended(s); w.classList.toggle('on', !!(I || E)); w.classList.toggle('past', !!E);
  if (I) { const save = I.after != null && I.braced - I.after >= .01 && I.eta < 8 && !(s.braceT > S.time) && !((s.abCD || {}).brace > S.time);
    set(w, `<b>${I.n}</b> missile${I.n > 1 ? 's' : ''}` + (I.hits == null ? '' : ` <u>-${I.down}</u> shot down${I.wide ? ` <u>-${I.wide}</u> miss` : ''} = <b>${I.hits}</b> hit${I.hits === 1 ? '' : 's'}`) + `<em>${Math.max(0, Math.round(I.eta))} s</em>`
      + (I.after == null ? '' : `<div>${I.hits ? hullTo(I.hull, I.after) : 'none get through'}${save ? ` · <kbd>B</kbd> brace: ${pct(I.braced)}` : ''}${I.behind ? ` · ${I.behind} more behind` : ''}</div>`)); }
  else if (E) set(w, `${plural(E.n, 'missile')}: ${E.down} shot down, ${E.wide ? `${E.wide} missed, ` : ''}${plural(E.hits, 'hit')}<div>${E.hits ? hullTo(E.hull0, E.hull1) : 'none got through'}</div>`);
  // her own racks
  const o = el.querySelector('.cown'), t = c.t, mine = SV.endedOurs(); let h = '';
  if (t && b.msl) { const L = consort(s), line = (key, f, wait) => f ? `<div><kbd>${key}</kbd>${plural(f.n, 'missile')} <u>-${Math.round(f.down)}</u> shot down = <b>${Math.max(0, f.n - Math.round(f.down) - Math.round(f.wide))}</b> hit${f.n - Math.round(f.down) - Math.round(f.wide) === 1 ? '' : 's'} in ${Math.round(f.last)} s, ${f.hull < t.hp / t.def.hp - .005 ? `her hull ${pct(t.hp / t.def.hp)} <i>&gt;</i> ${pct(f.hull)}` : 'her shields hold'}</div>` : wait;
    const cd = SV.rackWait(s), one = SV.shot('own' + s.id, [s], t), all = L.length > 1 ? SV.shot('all' + s.id, L, t) : null;
    h = line('T', one, cd > .3 && cd < 1e8 ? `<div><kbd>T</kbd>racks reloading</div>` : '') + (all && (!one || all.n > one.n) ? line('Shift+T', all, '') : ''); }
  if (mine) h += `<div class="past">Our ${plural(mine.n, 'missile')} at ${mine.T.title || mine.T.def.name}: ${mine.down} shot down, ${mine.wide ? `${mine.wide} missed, ` : ''}${plural(mine.hits, 'hit')}, ${mine.T.dead ? 'destroyed' : mine.hits ? hullTo(mine.hull0, mine.hull1) : 'no harm done'}</div>`;
  set(o, h); o.classList.toggle('on', !!h);
}

// ---------------------------------------------------------------- the hands on her. These run before the battle's own keys and orders
const PASS = new Set(['p', 'b', 'n', 'j', 'c', 'h', 'f9', 'v', 'o']); // pause, her abilities, help
const typing = e => e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA');
const eat = e => { e.preventDefault(); e.stopImmediatePropagation(); };
const held = { a: false, d: false };
const overlay = () => ['help', 'smodal'].some(i => { const x = document.getElementById(i); return x && !x.classList.contains('hide'); });
export function initHelm(cv) {
  addEventListener('keydown', e => {
    if (S.mode !== 'battle' || S.gameState !== 'play' || typing(e) || e.ctrlKey || e.metaKey || overlay()) return;
    const k = e.key.toLowerCase(), c = S.conn;
    if (!c) { if (k === 'z' && !e.repeat && !document.body.classList.contains('bdep')) { eat(e); take(); } return; }
    if (k === 'x' && e.shiftKey) return;
    if (PASS.has(k)) return;
    eat(e);
    if (k === 'z' || k === 'escape') { if (!e.repeat) give(); }
    else if (k === 'w' || k === 's') c.thr = clamp(c.thr + (k === 'w' ? .1 : -.1), 0, 1);
    else if (k === 'a' || k === 'd') { held[k] = true; c.turn = (held.d ? 1 : 0) - (held.a ? 1 : 0); }
    else if (k === 'x') c.thr = 0;
    else if (k === 'm' && !e.repeat) document.body.classList.toggle('connall'); // the bars and the map, when they are wanted
    else if (k === 'r' && !e.repeat && c.on && hyp(c.s.vx, c.s.vy) > 5) { c.flip = true; c.hold = c.s.a; c.mx = S.mouse.x; c.my = S.mouse.y; sfx('ack'); }
    else if (k === 'tab') next(c);
    else if (k === 't' && !e.repeat) { const b = bearing(c.s, c.t); if (!c.t || !b.msl) { toast(!b.ammo ? 'No missiles left' : !c.t ? 'No target ahead for the missiles' : `Out of missile reach (${km(b.mslR)})`, 'bad'); sfx('deny'); } else { c.volley = S.time + 3; c.s.volT = S.time + 3; c.s.volAt = c.t; if (e.shiftKey) { const L = consort(c.s).filter(o => o !== c.s); for (const o of L) { o.volT = S.time + 3; o.volAt = c.t; } } sfx('ack'); } }
    else if (k === 'f' && !e.repeat) closeUp(c.s);
  }, true);
  addEventListener('keyup', e => { const k = e.key.toLowerCase(); if (k in held) { held[k] = false; if (S.conn) { const c = S.conn; c.turn = (held.d ? 1 : 0) - (held.a ? 1 : 0); if (!c.turn && !c.rmb) stay(c); } } }, true);
  addEventListener('blur', () => { held.a = held.d = false; if (S.conn) { S.conn.fire = S.conn.rmb = false; S.conn.turn = 0; } });
  addEventListener('mousedown', e => { const c = S.conn; if (!c || e.target !== cv) return; eat(e); S.mouse.x = e.clientX; S.mouse.y = e.clientY;
    if (e.button === 0) c.fire = true; else if (e.button === 2) { c.hold = c.s.a; c.flip = false; c.rmb = true; } }, true);
  addEventListener('mouseup', e => { const c = S.conn; if (!c) return; if (e.button === 0) c.fire = false; else if (e.button === 2 && c.rmb) { c.rmb = false; stay(c); } if (e.target === cv) eat(e); }, true);
  addEventListener('wheel', e => { const c = S.conn; if (!c || e.target !== cv) return; eat(e); if (e.shiftKey) c.zoom = clamp(c.zoom * Math.exp((e.deltaY || e.deltaX) * .001), .6, 3); else c.thr = clamp(Math.round((c.thr - Math.sign(e.deltaY) * .05) * 100) / 100, 0, 1); }, { capture: true, passive: false });
}
// close up: her consorts take station round her, so that every ship's point defence covers the others. Again to open out
function closeUp(s) {
  const g = s.group; if (!g || g.members.length < 2) { toast('She has no consorts to close up', 'bad'); sfx('deny'); return; }
  if (g.closed) { g.formation = g.closed.f; g.stance = g.closed.st; g.closed = null; toast('Open out: the group is back in its own formation', ''); }
  else { g.closed = { f: g.formation, st: g.stance }; g.formation = 'screen'; g.stance = 'defensive'; for (const m of g.members) if (m !== g.flag && m !== s && !m.def.fighter && !m.def.boarder) { m.order = { type: 'form', g }; m.engage = null; }
    toast(g.flag === s ? 'Close up on me: point defence covers every ship' : `Close up on ${name(g.flag)}: she leads this group`, 'good'); }
  sfx('ack'); forceUI();
}
// keep the heading she has until the pointer moves
function stay(c) { c.hold = c.s.a; c.flip = false; c.mx = S.mouse.x; c.my = S.mouse.y; }
