// GD1: test vectors for godot/rules/jsmath.gd — Math.exp, Math.log and ** as this Node's V8 computes them, as hex bytes.
//   node godot/tests/jsmath_vectors.mjs [--n 60000] [--out /tmp/jsmath.txt]
// Each line: x exp(x) y log(y) a b a**b. The inputs cover the planet war's range (odds, walls) and far beyond it.
import { writeFileSync } from 'fs';
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const N = +arg('n', 60000), OUT = arg('out', '/tmp/jsmath.txt');
let s = 999; const r = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
const b = Buffer.alloc(8), h = x => { b.writeDoubleLE(x); return b.toString('hex'); };
const ex = [0, 1e-300, -30, 30, 1, -1, .5, 700, -700, 1e-9], lg = [1, 2, 1e-310, 1e-12, 1.0000001, .9999999, 1e300, .5];
const out = [];
for (let i = 0; i < N; i++) {
  const x = i < ex.length ? ex[i] : (r() - .5) * (i % 3 ? 20 : 1400), y = i < lg.length ? lg[i] : (i % 2 ? r() * 50 + 1e-3 : Math.exp((r() - .5) * 1400));
  const a = i % 4 ? 1 + r() * 2 : r() * 1e3, e = i % 5 ? r() * 4 : (r() - .5) * 60;
  out.push([h(x), h(Math.exp(x)), h(y), h(Math.log(y)), h(a), h(e), h(a ** e)].join(' '));
}
for (const [a, e] of [[1.52, 0], [1.52, 1], [1.52, 2], [1.52, .5], [1.52, 3], [1.52, 2.4], [1.52, .7], [2, -1074], [.5, 1100], [-2, 3], [-2, .5], [1, Infinity]])
  out.push([h(0), h(1), h(1), h(0), h(a), h(e), h(a ** e)].join(' '));
writeFileSync(OUT, out.join('\n') + '\n');
console.log(`${out.length} vectors written to ${OUT} (node ${process.version}, V8 ${process.versions.v8})`);
