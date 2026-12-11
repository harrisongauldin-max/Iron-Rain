// GD1 speed test, the JavaScript side: forecast(n = 200) on the legate's plan for Mercury in week 1 (claude/godot-trial.md).
//   node godot/bench/forecast_bench.mjs [--runs 7]
import { fileURLToPath, pathToFileURL } from 'url';
import path from 'path';
const here = path.dirname(fileURLToPath(import.meta.url));
const PW = await import(pathToFileURL(path.join(here, '../../js/planetwar.js')).href);
const i = process.argv.indexOf('--runs'), runs = i > 0 ? +process.argv[i + 1] : 7;
const spec = { world: 'mercury', by: 'rep', def: 'soc', troops: 8072, garrison: 5720, fort: 0, gun: 1, shield: 0, barracks: 1, loyalty: 50 };
const plan = PW.suggestPlan(spec);
const t = [];
let f;
for (let r = 0; r < runs + 1; r++) { const t0 = process.hrtime.bigint(); f = PW.forecast(spec, plan, 200); const ms = Number(process.hrtime.bigint() - t0) / 1e6; if (r) t.push(ms); } // the first run warms the JIT
t.sort((a, b) => a - b);
console.log(JSON.stringify({ engine: 'node ' + process.version, plan: plan.map(x => x.prov + ' ' + x.troops).join(' + '), forecast: f, ms_median: +t[t.length >> 1].toFixed(1), ms_min: +t[0].toFixed(1), runs }));
