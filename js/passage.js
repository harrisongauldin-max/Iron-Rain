// The passage between the campaign map and a battle, without a cut: the map's camera drops to the world where the fleets
// met, the battle takes over behind the same picture, and the view flies out to our line. Afterwards it goes back the same way.
// It works because the map and the battle share one scene and one scale: a world is the same size, in the same light, in
// both, so at the moment of the change the two draw the same thing. render.js keeps the world's spin and the stars where
// they were across it (S.fly), and builds the battle's hulls beforehand (warmBattle), while the battle screen is up.
import { S } from './state.js';
import { TANH, FOV, FOV0, ELEV, ELEV0, ELEV_MIN, AZ, setView, setFov, camDist, camOffset } from './cam.js';

const PI = Math.PI, R2 = PI / 180, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), mix = (a, b, k) => a + (b - a) * k, lmix = (a, b, k) => Math.exp(mix(Math.log(a), Math.log(b), k));
const ease = t => { t = clamp(t, 0, 1); return t * t * t * (t * (t * 6 - 15) + 10); }, turn = (a, b) => ((b - a + 3 * PI) % (2 * PI) + 2 * PI) % (2 * PI) - PI;
const DISC = .3, POINT_Z = 8e-4; // at the change: the world's radius as a share of the screen's height; in deep space, how far in the map goes
const IN_S = 2.4, OUT_S = 1.9;   // seconds from the world out to our line, and back
let M = null, F = null, ready = false; // the map's own flight; the battle's; and whether the map has just handed over
let mapAt = null;                // where on the map the battle is
let home = null;                 // the map's view before it dropped to the battle

// a machine that draws fewer than 14 frames a second would show it as a stutter: it gets the plain cut, as does anyone who asks for less motion
export const wanted = () => !!S.flyAlways || (!(S.gx && S.gx.zoom === false) && !(S.fps && S.fps < 14) && !matchMedia('(prefers-reduced-motion: reduce)').matches);
export const flying = () => !!(M || F);
const zAt = at => at.r > 1 ? DISC * S.H / at.r : POINT_Z;

// ---------------------------------------------------------------- what is hidden meanwhile, and the way to skip it
let passT = 0;
const veil = a => { const o = document.getElementById('ov'); if (o) o.style.opacity = a == null ? '' : String(clamp(a, 0, 1)); };
function curtain(on) { const c = document.body.classList; clearTimeout(passT); c.toggle('passage', on); c.toggle('passed', !on); if (!on) { veil(null); passT = setTimeout(() => c.remove('passed'), 600); } }
const skip = e => { if (!flying() || (e.type === 'keydown' && !/^(Escape|Enter| )$/.test(e.key))) return; e.stopImmediatePropagation(); if (e.cancelable) e.preventDefault(); if (e.type === 'wheel') return; if (M) M.t = M.dur; if (F) F.t = F.dur; };
for (const t of ['keydown', 'mousedown', 'wheel']) addEventListener(t, skip, { capture: true, passive: false });

// ---------------------------------------------------------------- on the map
// the spot keeps to a straight line across the screen while the view closes on it, so it never swings out of the frame
function glide(at, z1, off1, dur) {
  const c = S.cam, z0 = c.z, off0 = { x: (at.x - c.x) * z0, y: (at.y - c.y) * z0 };
  return new Promise(done => { M = { at, z0, z1, off0, off1, t: 0, dur, done }; S.fly = { x: at.x, y: at.y, az: 0, el: ELEV0, grow: 1 }; curtain(true); });
}
export function mapTick(dt) { // from the map's own frame, last, so nothing else moves its camera
  if (!M) return; const m = M; m.t += dt; const k = ease(m.t / m.dur), z = lmix(m.z0, m.z1, k), c = S.cam;
  c.z = z; c.x = m.at.x - mix(m.off0.x, m.off1.x, k) / z; c.y = m.at.y - mix(m.off0.y, m.off1.y, k) / z;
  const near = m.near ? 1 - k : k; veil(1 - near * 2.2); S.paradeK = clamp(1.6 - near * 1.7, 0, 1); // the names, and the parade of hulls, are the map's: they go as the battle nears
  if (m.t >= m.dur) { M = null; S.paradeK = 1; m.done(); }
}
const mapTime = (a, b) => clamp(.5 + .16 * Math.abs(Math.log(b / a)), .9, 1.8);
export async function toBattle(at) { // at: { x, y, r } on the map; r 0 in deep space
  home = { x: S.cam.x, y: S.cam.y, z: S.cam.z }; mapAt = at; ready = false; if (!at || !wanted()) return;
  const z1 = zAt(at); await glide(at, z1, { x: 0, y: 0 }, mapTime(S.cam.z, z1)); ready = true; S.paradeK = 0; S.parade = []; // the battle is set up in this same moment (battle.js, arrive)
}
export async function toMap(at) { // the battle is over and the map has just taken its place back
  const flown = ready; ready = false; S.paradeK = 1; const h = home; home = null; if (!h) return;
  if (!flown || !at) { Object.assign(S.cam, h); curtain(false); return; }
  Object.assign(S.cam, { x: at.x, y: at.y, z: zAt(at) }); S.paradeK = 0; const p = glide(at, h.z, { x: (at.x - h.x) * h.z, y: (at.y - h.y) * h.z }, mapTime(h.z, zAt(at))); M.near = true; veil(0);
  await p; S.fly = null; curtain(false);
}

// ---------------------------------------------------------------- in the battle
// a view as seen from the world: how far off the camera stands, how high and on which side, and how far it looks away from it
function poseNow(at) {
  const [ox, h, oy] = camOffset(camDist()), dx = S.cam.x + ox - at.x, dy = S.cam.y + oy - at.y;
  if (!(at.r > 1)) return { x: S.cam.x - at.x, y: S.cam.y - at.y, z: S.cam.z, el: ELEV, az: AZ, fov: FOV };
  const D = Math.hypot(dx, dy, h), e = Math.asin(clamp(h / D, -1, 1)), b = Math.atan2(-dx, dy);
  return { D, e, b, oe: ELEV - e, oa: turn(b, AZ), fov: FOV };
}
const poseMap = at => at.r > 1 ? { D: S.H / (2 * Math.tan(FOV0 * PI / 360) * zAt(at)), e: ELEV0, b: 0, oe: 0, oa: 0, fov: FOV0 } : { x: 0, y: 0, z: POINT_Z, el: ELEV0, az: 0, fov: FOV0 };
function place(at, A, B, k) {
  const fov = lmix(A.fov, B.fov, k); let el, az; setFov(fov);
  if (!(at.r > 1)) { az = A.az + turn(A.az, B.az) * k; el = mix(A.el, B.el, k); const z = lmix(A.z, B.z, k), w = A.z === B.z ? k : (z - A.z) / (B.z - A.z); setView(el, az); S.cam.x = at.x + mix(A.x, B.x, w); S.cam.y = at.y + mix(A.y, B.y, w); S.cam.z = z; }
  else {
    const D = lmix(A.D, B.D, k), e = mix(A.e, B.e, k), b = A.b + turn(A.b, B.b) * k; az = b + mix(A.oa, B.oa, k); el = clamp(e + mix(A.oe, B.oe, k), ELEV_MIN, 85 * R2);
    const h = Math.max(1, D * Math.sin(e)), d = h / Math.sin(el), g = d * Math.cos(el); setView(el, az);
    S.cam.x = at.x - D * Math.cos(e) * Math.sin(b) + g * Math.sin(az); S.cam.y = at.y + D * Math.cos(e) * Math.cos(b) - g * Math.cos(az); S.cam.z = S.H / (2 * TANH * d);
  }
  return az;
}
// one frame of it: the camera, the ships growing in from nothing (they are not on the map), and the names coming back at the end
export function fly() {
  if (!F) return false; const k = ease(F.t / F.dur), near = F.out ? 1 - k : k, az = place(F.at, F.A, F.B, k);
  S.fly = Object.assign(S.fly || {}, { x: F.at.x, y: F.at.y, az, el: ELEV, grow: ease(near / .3) }); veil((near - .7) / .3); return true;
}
export function arrive(at) { // the battle has just been set up and its opening view chosen: start from the map's picture instead
  if (!ready) return; const s = S.follow && S.follow.shot, keep = { x: S.cam.x, y: S.cam.y, z: S.cam.z }; setView(s ? s.el : ELEV0, s ? s.az : 0); setFov(s ? s.fov : FOV0);
  F = { at, A: poseMap(at), B: poseNow(at), t: 0, dur: IN_S, keep, view: [ELEV, AZ, FOV] }; curtain(true); fly();
}
export function depart(at, done) { // the battle is decided: up and away, then done() puts the map back
  if (F) stop(); if (!wanted()) { ready = false; done(); return; }
  S.follow = null; S.dirShot = null; ready = true; F = { at, A: poseNow(at), B: poseMap(at), t: 0, dur: OUT_S, out: true, done }; curtain(true);
}
export function tick(dt) { // from battleTick, the battle's own clock; true while the view is on its way out
  if (!F) return false; F.t += dt; if (F.t < F.dur) return !!F.out;
  const f = F; f.t = f.dur; if (f.out) { fly(); F = null; f.done(); if (mapAt) { S.cam.x = mapAt.x; S.cam.y = mapAt.y; S.cam.z = zAt(mapAt); S.fly.x = mapAt.x; S.fly.y = mapAt.y; S.fly.az = 0; S.paradeK = 0; S.parade = []; veil(0); } return true; } // the map is drawn from the same spot in this very frame; its own flight follows (toMap)
  stop(); return false;
}
export function abort() { M = F = null; ready = false; home = null; S.fly = null; S.paradeK = 1; curtain(false); }
export function stop() { // there: or the player has begun the battle, or taken the view somewhere else
  if (!F) return; const f = F; F = null; S.fly = null; if (f.keep) { Object.assign(S.cam, f.keep); setView(f.view[0], f.view[1]); setFov(f.view[2]); } curtain(false);
}
