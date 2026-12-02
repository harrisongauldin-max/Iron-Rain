import * as THREE from 'three';
import fs from 'fs';
const PI = Math.PI, TAU = PI * 2;
const SL = ['hull','trim','dark','glow','armour','gun','red','green','shield','lt'];
function build(type) {
  const parts = []; const M = Object.fromEntries(SL.map(k => [k, k]));
  const add = (geo, mat, x = 0, y = 0, zz = 0, ry = 0) => { const g = geo.index ? geo.toNonIndexed() : geo; g.rotateY(ry); g.translate(x, y, zz); const m = { geo: g, mat, rotation: { x: 0 }, scale: { setScalar(){} } }; parts.push(m); return m; };
  const blink = [];
  if (type === 'station') {
    const tor = (r, t, mat) => { const m = add(new THREE.TorusGeometry(r, t, 10, 96), mat); m.geo.rotateX(PI / 2); return m; };
    tor(.82, .075, M.hull); tor(.92, .012, M.trim); tor(.72, .012, M.trim);
    for (let i = 0; i < 8; i++) { const a = i / 8 * TAU; add(new THREE.BoxGeometry(.24, .13, .18), M.dark, Math.cos(a) * .82, 0, Math.sin(a) * .82, -a); add(new THREE.BoxGeometry(.25, .02, .035), M.trim, Math.cos(a) * .82, .07, Math.sin(a) * .82, -a); blink.push(add(new THREE.SphereGeometry(.025, 8, 6), M.lt, Math.cos(a) * .97, 0, Math.sin(a) * .97)); }
    for (let i = 0; i < 4; i++) { const a = i / 4 * TAU + PI / 4; add(new THREE.BoxGeometry(.48, .05, .06), M.hull, Math.cos(a) * .49, 0, Math.sin(a) * .49, -a); }
    add(new THREE.CylinderGeometry(.3, .34, .22, 24), M.dark); add(new THREE.CylinderGeometry(.31, .31, .02, 24), M.trim, 0, .11);
    add(new THREE.CylinderGeometry(.12, .2, .26, 16), M.hull, 0, .24); add(new THREE.CylinderGeometry(.025, .04, .5, 8), M.hull, 0, .5);
    add(new THREE.SphereGeometry(.09, 16, 12), M.trim, 0, .38); blink.push(add(new THREE.SphereGeometry(.03, 8, 6), M.lt, 0, .76));
    add(new THREE.CylinderGeometry(.18, .3, .2, 16), M.hull, 0, -.2);
  } else if (type === 'outpost') {
    add(new THREE.CylinderGeometry(.55, .55, .24, 6), M.dark); add(new THREE.CylinderGeometry(.56, .56, .02, 6), M.trim, 0, .12);
    for (let i = 0; i < 3; i++) { const a = i / 3 * TAU; add(new THREE.BoxGeometry(.5, .1, .16), M.hull, Math.cos(a) * .75, 0, Math.sin(a) * .75, -a); add(new THREE.CylinderGeometry(.09, .09, .16, 10), M.trim, Math.cos(a) * 1, 0, Math.sin(a) * 1); }
    add(new THREE.CylinderGeometry(.2, .26, .2, 12), M.hull, 0, .22); add(new THREE.SphereGeometry(.17, 16, 12), M.glow, 0, .36);
    { const m = add(new THREE.TorusGeometry(1.08, .02, 6, 48), M.trim); m.geo.rotateX(PI / 2); } for (let i = 0; i < 6; i++) { const a = i / 6 * TAU + .3; blink.push(add(new THREE.SphereGeometry(.025, 6, 4), M.lt, Math.cos(a) * 1.08, 0, Math.sin(a) * 1.08)); }
  } else if (type === 'gunplat') {
    const sh = new THREE.Shape([[.9, 0], [-.6, .75], [-.35, 0], [-.6, -.75]].map(([x, y]) => new THREE.Vector2(x, -y)));
    const eg = new THREE.ExtrudeGeometry(sh, { depth: .22, bevelEnabled: false }); eg.rotateX(-PI / 2); eg.translate(0, -.11, 0); add(eg, M.hull);
    const eg2 = new THREE.ExtrudeGeometry(sh, { depth: .02, bevelEnabled: false }); eg2.rotateX(-PI / 2); eg2.scale(1.03, 1, 1.03); eg2.translate(0, .1, 0); add(eg2, M.trim);
    const eg3 = new THREE.ExtrudeGeometry(sh, { depth: .12, bevelEnabled: false }); eg3.rotateX(-PI / 2); eg3.scale(.9, 1, .9); eg3.translate(.02, .12, 0); add(eg3, M.dark);
    for (const [x, zz] of [[.35, 0], [-.05, .32], [-.05, -.32]]) { add(new THREE.CylinderGeometry(.11, .14, .08, 10), M.armour, x, .27, zz); add(new THREE.CylinderGeometry(.08, .08, .02, 10), M.dark, x, .32, zz); }
    add(new THREE.CylinderGeometry(.07, .07, .05, 12), M.glow, -.42, .26, 0); add(new THREE.CylinderGeometry(.012, .02, .5, 6), M.hull, -.25, .45, 0); blink.push(add(new THREE.SphereGeometry(.03, 8, 6), M.lt, -.25, .72, 0));
  } else if (type === 'shieldplat') {
    add(new THREE.CylinderGeometry(.8, .7, .16, 32), M.dark); add(new THREE.TorusGeometry(.8, .025, 6, 48), M.trim).geo.rotateX(PI / 2);
    for (let i = 0; i < 3; i++) { const a = i / 3 * TAU; add(new THREE.CylinderGeometry(.03, .05, .5, 8), M.hull, Math.cos(a) * .5, .25, Math.sin(a) * .5); }
    for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; add(new THREE.BoxGeometry(.08, .1, .14), M.hull, Math.cos(a) * .72, .1, Math.sin(a) * .72, -a); add(new THREE.BoxGeometry(.04, .02, .1), M.glow, Math.cos(a) * .76, .17, Math.sin(a) * .76, -a); }
    blink.push(add(new THREE.SphereGeometry(.35, 24, 16), M.shield, 0, .35));
  }
  return parts;
}
const out = {};
for (const t of ['station','outpost','gunplat','shieldplat']) { const P = []; const N = []; const S = []; let tris = 0; for (const m of build(t)) { m.geo.computeVertexNormals(); P.push(...m.geo.attributes.position.array); N.push(...m.geo.attributes.normal.array); const n = m.geo.attributes.position.count / 3; tris += n; for (let i = 0; i < n; i++) S.push(SL.indexOf(m.mat)); } out[t] = { p: P, n: N, s: S, tris }; }
fs.writeFileSync('structs.json', JSON.stringify(out)); console.log('ok');
