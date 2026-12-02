// dumps every model to JSON for the software rasterizer: ships (per faction), stations, missiles, ground figures
import * as THREE from 'three';
import { buildHull, buildStation, missileGeoOf, PAINT, paintOf, SLOT } from './js/hulls.js';
import { figureGeo, KINDS, PLANNED, CORPSE_KINDS } from './js/groundmodels.js';
import { LEN_M } from './js/data.js';
import fs from 'fs';
const hexc = h => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };
const TEAM = { core: '#f2c14e', rising: '#ff4b3e', rim: '#5fc7d6', none: '#9aa0a6' };
const out = {};
const slotCol = (fac, type) => { const P = paintOf(type, fac), t = hexc(TEAM[fac] || TEAM.none), mixc = (a, b, k) => a.map((v, i) => v * (1 - k) + b[i] * k);
  return { 0: hexc(P.hull), 1: mixc(hexc(P.hull), t, Math.max(.6, P.trimMix || 0)), 2: hexc(P.dark), 3: [1, .75, .4], 4: hexc(P.armour), 5: hexc(P.gun), 6: [1, .2, .15], 7: [.3, 1, .4] }; };
const emOf = s => (s === 3 || s === 6 || s === 7) ? 1 : 0;
const which = process.argv[2] || 'all';
if (which === 'all' || which === 'ships') for (const type of Object.keys(LEN_M)) { if (['ripwing', 'starshell'].includes(type)) continue;
  for (const fac of (process.argv[3] ? process.argv[3].split(',') : ['core'])) { let h; try { h = buildHull(type, fac); } catch (e) { console.log('ERR', type, fac, e.message); continue; }
    const g = h.geo, tri = (g.index ? g.index.count : g.attributes.position.count) / 3, slots = new Int8Array(tri); for (const grp of g.groups) for (let t = grp.start / 3; t < (grp.start + grp.count) / 3; t++) slots[t] = grp.materialIndex;
    const ng = g.index ? g.toNonIndexed() : g.clone(); ng.computeVertexNormals(); const SC = slotCol(fac, type), c = [], e = [], P = ng.attributes.position.array, p = new Float32Array(P.length);
    for (let i = 0; i < P.length; i += 3) { p[i] = P[i + 2]; p[i + 1] = P[i + 1]; p[i + 2] = P[i]; }   // bow along +z for the viewer
    const N = ng.attributes.normal.array, n = new Float32Array(N.length); for (let i = 0; i < N.length; i += 3) { n[i] = N[i + 2]; n[i + 1] = N[i + 1]; n[i + 2] = N[i]; }
    for (let t = 0; t < tri; t++) for (let k = 0; k < 3; k++) { c.push(...SC[slots[t]]); e.push(emOf(slots[t])); }
    out['ship_' + type + '_' + fac] = { p: Array.from(p), c, n: Array.from(n), t: new Array(tri * 3).fill(0), e }; console.log(type, fac, tri); } }
if (which === 'all' || which === 'stations') for (const type of ['station', 'outpost', 'gunplat', 'shieldplat']) { const p = [], c = [], n = [], e = [];
  const COL = { hull: '#4a4a54', armour: '#5c5c66', dark: '#1e1e24', gun: '#34343a', trim: '#f2c14e', glow: '#ffb060', win: '#ffd9a0', lt: '#ff5040' };
  for (const [slot, geo] of buildStation(type)) { const g = geo.index ? geo.toNonIndexed() : geo; g.computeVertexNormals(); const cc = hexc(COL[slot] || '#888888'), em = ['glow', 'win', 'lt'].includes(slot) ? 1 : 0;
    p.push(...g.attributes.position.array); n.push(...g.attributes.normal.array); for (let i = 0; i < g.attributes.position.count; i++) { c.push(...cc); e.push(em); } }
  out['st_' + type] = { p, c, n, t: new Array(p.length / 3).fill(0), e }; console.log(type, p.length / 9); }
if (which === 'all' || which === 'ground') for (const k of [...KINDS, 'stork', ...PLANNED, 'drop', 'standard', ...CORPSE_KINDS]) { const g = figureGeo(k); out[k] = { p: Array.from(g.attributes.position.array), c: Array.from(g.attributes.color.array), n: Array.from(g.attributes.normal.array), t: Array.from(g.attributes.tm.array), e: Array.from(g.attributes.em.array) }; }
if (which === 'all' || which === 'missiles') for (const k of ['std', 'emp', 'nuke']) { const g0 = missileGeoOf(k), g = g0.index ? g0.toNonIndexed() : g0.clone(); g.computeVertexNormals(); const A = g.attributes; out['msl_' + k] = { p: Array.from(A.position.array), c: Array.from(A.color.array), n: Array.from(A.normal.array), t: Array.from((A.tm || { array: new Float32Array(A.position.count) }).array), e: Array.from((A.em || { array: new Float32Array(A.position.count) }).array) }; }
fs.writeFileSync('figs.json', JSON.stringify(out)); console.log(Object.keys(out).length, 'models');
