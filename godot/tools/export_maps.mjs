// GD1: export a world's painted maps from the game's own painter (js/planetgen.js) as PNG files for the Godot globe.
//   node godot/tools/export_maps.mjs [--world mercury] [--w 2048] [--out godot/globe/maps]
// Writes <world>_day.png (RGBA: the surface colour; alpha = water, as planetgen paints it), <world>_night.png (RGB city
// light) and <world>_height.png (grey elevation). Rows run north to south (planetgen stores them south first; flipped here).
import { writeFileSync, mkdirSync } from 'fs';
import { deflateSync } from 'zlib';
import { fileURLToPath, pathToFileURL } from 'url';
import path from 'path';
const here = path.dirname(fileURLToPath(import.meta.url));
const G = await import(pathToFileURL(path.join(here, '../../js/planetgen.js')).href);
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const world = arg('world', 'mercury'), W = +arg('w', 2048), out = arg('out', path.join(here, '../globe/maps'));

const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc = b => { let c = -1; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
const chunk = (type, data) => { const t = Buffer.from(type, 'ascii'), len = Buffer.alloc(4), cr = Buffer.alloc(4); len.writeUInt32BE(data.length); cr.writeUInt32BE(crc(Buffer.concat([t, data]))); return Buffer.concat([len, t, data, cr]); };
// a PNG from rows stored bottom-up (planetgen's order), channels: 1 grey, 3 RGB (taken from RGBA), 4 RGBA
function png(src, w, h, srcCh, ch) {
  const raw = Buffer.alloc((w * ch + 1) * h);
  for (let y = 0; y < h; y++) { const o = y * (w * ch + 1), r = (h - 1 - y) * w; raw[o] = 0;
    for (let x = 0; x < w; x++) for (let c = 0; c < ch; c++) raw[o + 1 + x * ch + c] = src[(r + x) * srcCh + c]; }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = { 1: 0, 3: 2, 4: 6 }[ch]; ihdr[10] = ihdr[11] = ihdr[12] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))]);
}
const t0 = Date.now();
const g = G.generate(world, W);
mkdirSync(out, { recursive: true });
writeFileSync(path.join(out, `${world}_day.png`), png(g.day, g.W, g.H, 4, 4));
if (g.night) writeFileSync(path.join(out, `${world}_night.png`), png(g.night, g.W, g.H, 4, 3));
if (g.hgt) writeFileSync(path.join(out, `${world}_height.png`), png(g.hgt, g.W, g.H, 1, 1));
console.log(`${world} ${g.W}×${g.H} painted and written to ${out} in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
