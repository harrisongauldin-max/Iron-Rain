import { buildHull } from './js/hulls.js';
import fs from 'fs';
const out = {};
const list = [['dread','core','pax'],['dread','core','invictus'],['dread','rising','pandora'],['dread','core','spear'],['dread','rising','pax'],['dread','core','']];
for (const [type, fac, vb] of list) { const h = buildHull(type, fac, vb); const g = h.geo; const tri = (g.index ? g.index.count : g.attributes.position.count) / 3; const slots = new Int8Array(tri); for (const grp of g.groups) for (let t = grp.start/3; t < (grp.start+grp.count)/3; t++) slots[t] = grp.materialIndex; const ng = g.index ? g.toNonIndexed() : g; ng.computeVertexNormals();
  out[(vb||'dread')+':'+fac] = { p: Array.from(ng.attributes.position.array), n: Array.from(ng.attributes.normal.array), s: Array.from(slots), fac, tris: tri }; }
fs.writeFileSync('hulls.json', JSON.stringify(out)); console.log('ok');
