import { generate } from './js/planetgen.js';
import fs from 'fs';
const ids = process.argv.slice(2);
for (const id of ids) { const t0 = Date.now(); const r = generate(id, 1024); fs.writeFileSync(`pl_${id}.bin`, Buffer.from(r.day.buffer)); if (r.night) fs.writeFileSync(`pl_${id}_n.bin`, Buffer.from(r.night.buffer)); if (r.clouds) fs.writeFileSync(`pl_${id}_c.bin`, Buffer.from(r.clouds.buffer)); if (r.hgt) fs.writeFileSync(`pl_${id}_h.bin`, Buffer.from(r.hgt.buffer)); console.log(id, r.W, r.cW, Date.now() - t0, 'ms'); }
