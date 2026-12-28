// The camera: a perspective view over the game plane at a tilt.
// S.cam.{x,y} is the ground point at the screen centre; S.cam.z is pixels per world unit there.
// World (x, y, height) maps to render space (x, height, y): screen-down is world +y, as in 2D.
// The tilt (ELEV) and the bearing (AZ, round the vertical) can change: the follow camera drops low and orbits its
// ship. Everything that maps between the screen and the world goes through projectTo and toWorld below, which read
// the same live values, so the two always agree.
import { S } from './state.js';

export const FOV0 = 36;                   // the normal vertical field of view, degrees
export let FOV = FOV0;                    // the field of view in use: a long lens for the battle's opening shot (composeOpening), FOV0 otherwise
export const ELEV0 = 55 * Math.PI / 180;  // the normal elevation above the plane
export const ELEV_MIN = 1.5 * Math.PI / 180; // the lowest the view goes: the opening shot looks along the plane; the follow camera's own floor is 24° (input.js)
export let TANH = Math.tan(FOV * Math.PI / 360);
export let ELEV = ELEV0, SE = Math.sin(ELEV), CE = Math.cos(ELEV), AZ = 0, SA = 0, CA = 1;
// set the tilt and the bearing; AZ 0 is the normal view, north up
export function setView(elev, az = 0) {
  ELEV = Math.min(85 * Math.PI / 180, Math.max(ELEV_MIN, elev)); SE = Math.sin(ELEV); CE = Math.cos(ELEV);
  AZ = ((az % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI) - Math.PI; SA = Math.sin(AZ); CA = Math.cos(AZ);
}
// the lens: projectTo, toWorld and the renderer's camera all read TANH, so they agree whatever the field of view
export function setFov(deg) { FOV = Math.min(90, Math.max(3, deg)); TANH = Math.tan(FOV * Math.PI / 360); }
// The fleet view in battle: the tilt goes with the zoom. Close in it is low, so the fleet is seen across the field with
// the world behind it; pulled far back it rises to a map. It stays above the lens's half-angle, so every point of the
// screen is still a point on the plane and an order given anywhere lands where it was clicked.
export const calmEl = z => { const t = Math.min(1, Math.max(0, (Math.log(z) - Math.log(.007)) / (Math.log(.09) - Math.log(.007)))), k = t * t * (3 - 2 * t); return (54 - 32.5 * k) * Math.PI / 180; };
export const viewIsDefault = () => Math.abs(ELEV - ELEV0) < 1e-4 && Math.abs(AZ) < 1e-4;

export const camDist = (z = S.cam.z) => S.H / (2 * TANH * z);
// where the camera sits relative to the ground point it looks at, in render space
export const camOffset = (d = camDist()) => [-d * CE * SA, d * SE, d * CE * CA];

// screen pixel → point on the game plane
export function toWorld(sx, sy) {
  const d = camDist(), A = S.W / S.H;
  const nx = (sx - S.W / 2) / (S.W / 2) * TANH * A, ny = -(sy - S.H / 2) / (S.H / 2) * TANH;
  const dx = nx, dy = -SE + ny * CE, dz = -CE - ny * SE;   // forward + right·nx + up·ny
  const t = Math.min(-(d * SE) / Math.min(dy, -1e-6), d * 60);   // a ray over the horizon (the low opening shot) lands far off, not at infinity
  const lx = t * dx, ly = d * CE + t * dz;                  // in the camera's bearing; turned back to the world's
  return [S.cam.x + lx * CA - ly * SA, S.cam.y + lx * SA + ly * CA];
}

// world point (with optional height) → screen; writes into o = {x, y, k, ok}; k is pixels per world unit at that depth
export function projectTo(o, x, y, h = 0) {
  const d = camDist(), X = x - S.cam.x, Y = y - S.cam.y, lx = X * CA + Y * SA, ly = -X * SA + Y * CA;
  const rx = lx, ry = h - d * SE, rz = ly - d * CE;
  const cy = ry * CE - rz * SE, depth = -SE * ry - CE * rz;
  if (depth < d * .02) { o.ok = false; o.x = o.y = -1e5; o.k = 0; return o; }
  const k = (S.H / 2) / (TANH * depth);
  o.x = S.W / 2 + rx * k; o.y = S.H / 2 - cy * k; o.k = k; o.ok = true; return o;
}
const P0 = { x: 0, y: 0, k: 0, ok: false };
export function project(x, y, h = 0) { projectTo(P0, x, y, h); return [P0.x, P0.y, P0.k, P0.ok]; }
export function onScr(x, y, m = 0, h = 0) {
  projectTo(P0, x, y, h); return P0.ok && P0.x > -m && P0.y > -m && P0.x < S.W + m && P0.y < S.H + m;
}
// a world heading as it looks on screen (for icons drawn flat on the overlay)
export const screenAng = a => Math.atan2(Math.sin(a - AZ) * SE, Math.cos(a - AZ));
// the ground footprint of the screen: its four corners in world units (under the opening shot's low tilt the top edge misses the plane and its corners land 60 camera-distances out)
export function footprint() { return [toWorld(0, 0), toWorld(S.W, 0), toWorld(S.W, S.H), toWorld(0, S.H)]; }

// The battle's opening shot (A1 gap 1): our fleet low in the frame, the world it has come for looming beyond it. A long
// lens from well behind the flagship makes a world 50,000–100,000 km off read as a planet rather than a dot; the view
// looks almost along the plane (ELEV_MIN) so the world sits in the upper part of the frame and the hulls below it.
// Given the flagship (x, y, visual radius vr) and the world (wx, wy, radius wr), returns { x, y, z, el, az, fov }: the point to
// look at (a little ahead of the flagship, so she sits in the lower third), the zoom, the tilt, the bearing (the world
// up-screen) and the lens. Pure geometry from S.W / S.H; the caller sets the camera.
export function composeOpening(x, y, vr, wx, wy, wr) {
  const L = Math.hypot(wx - x, wy - y) || 1, ux = (wx - x) / L, uy = (wy - y) / L, az = Math.atan2(ux, -uy);
  const H = S.H, r2d = 180 / Math.PI;
  // the lens: the world's disc a quarter of the frame tall (it is wr / (L + the camera's own distance) in angle; the second pass corrects for that)
  let fov = 8 * Math.atan(wr / L) * r2d, d = 0, z = 0, el = ELEV_MIN, s = 0;
  for (let i = 0; i < 3; i++) {
    fov = Math.min(30, Math.max(3.5, fov));
    const th = Math.tan(fov * Math.PI / 360);
    el = Math.max(ELEV_MIN, .22 * fov / r2d + (d ? Math.atan(d * Math.sin(el) / (d * Math.cos(el) + L)) : 0)); // the world's centre .22 of the frame above the middle
    // the look point s ahead of the flagship puts her .12 of the frame below the middle; the zoom gives her hull .2 of the frame
    const dep = el + .12 * fov / r2d;
    d = d || H / (2 * th); s = Math.max(0, d * Math.cos(el) - d * Math.sin(el) / Math.tan(dep));
    const near = Math.max(d * .3, d - s); z = .2 * H / (2 * Math.max(8, vr)) * near / d; d = H / (2 * th * z);
    fov = 8 * Math.atan(wr / (L + d * Math.cos(el))) * r2d;
  }
  return { x: x + ux * s, y: y + uy * s, z, el, az, fov };
}
