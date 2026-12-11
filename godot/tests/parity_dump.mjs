// GD1 parity, the JavaScript side (claude/godot-trial.md). Plays Mercury wars with js/planetwar.js and writes, for each
// seed, the whole state of the war after every week as JSON lines; godot/tests/parity.gd replays the same seeds with
// godot/rules/planet_war.gd and compares field by field.
//   node godot/tests/parity_dump.mjs [--seeds 200] [--out /tmp/parity.jsonl]
// The wars cycle through five variants so that every path of the rules is played: the week-1 Rain as the campaign has
// it; a lit Shield Array with the garrison's field generators; commanders on both sides with the orbit lost some weeks
// and the garrison's generators dark; every battle fought (battleSpec, then settle with a made-up result); and
// aiPlanet defending. The legate's plan for each variant is suggestPlan's.
// Numbers: whole numbers are written as JSON numbers; any other number as "f:" and the 16 hex digits of its IEEE-754
// bytes (little-endian), so Godot's parser cannot round them.
import { writeFileSync, readFileSync } from 'fs';
import { fileURLToPath, pathToFileURL } from 'url';
import path from 'path';
const here = path.dirname(fileURLToPath(import.meta.url));
const PW = await import(pathToFileURL(path.join(here, '../../js/planetwar.js')).href);
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const SEEDS = +arg('seeds', 200), OUT = arg('out', '/tmp/parity.jsonl');

const rng = s => { s = s >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; };
const BASE = { world: 'mercury', by: 'rep', def: 'soc', troops: 8072, garrison: 5720, fort: 0, gun: 1, shield: 0, barracks: 1, loyalty: 50 };
const DEFC = [{ id: 'd1', name: 'Cassius au Bellona', ar: 1.08, t: ['shield', 'discipline'] }, { id: 'd2', name: 'A Praetor of the Garrison', ar: 1.02, t: ['quarter'] }];
const ATTC = [{ id: 'a1', name: 'Darrow au Andromedus', ar: 1.12, t: ['rain', 'hunter', 'butcher'] }, { id: 'a2', name: 'Sevro au Barca', ar: 1.05, t: ['beloved', 'inspiring'] }];
export const VARIANTS = [
  { name: 'week 1', spec: { ...BASE }, mode: 'tick', ai: 'stand' },
  { name: 'shield 1, field generators', spec: { ...BASE, shield: 1, defGens: 2 }, mode: 'tick', ai: 'stand' },
  { name: 'commanders, orbit, dark', spec: { ...BASE, shield: 2, fort: 1, gun: 2, loyalty: 70, defCmdrs: DEFC }, mode: 'tick', ai: 'stand', cmdrs: ATTC, gens: 1, weather: true },
  { name: 'fought', spec: { ...BASE, shield: 3, defGens: 1, barracks: 2 }, mode: 'fought', ai: 'stand' },
  { name: 'aiPlanet defending', spec: { ...BASE }, mode: 'tick', ai: 'aidef' },
];

// the canonical form both sides compare: plain data, whole numbers as numbers, the rest as their bytes
const buf = Buffer.alloc(8);
export const enc = v => {
  if (typeof v === 'number') { if (Number.isInteger(v) && Math.abs(v) < 2 ** 53) return v === 0 ? 0 : v; buf.writeDoubleLE(v); return 'f:' + buf.toString('hex'); }
  if (Array.isArray(v)) return v.map(x => x === undefined ? null : enc(x));
  if (v && typeof v === 'object') { const o = {}; for (const k of Object.keys(v)) if (v[k] !== undefined) o[k] = enc(v[k]); return o; }
  return v;
};

export function synth(sp, rnd) { // a made-up fought result, drawn from the same dice on both sides
  const won = rnd() < sp.planet.odds;
  return { won, att0: sp.att.total, attLeft: Math.round(sp.att.total * (won ? .5 + rnd() * .4 : .1 + rnd() * .4)), def0: sp.def.men,
    defLeft: Math.round(sp.def.men * (won ? .1 + rnd() * .3 : .5 + rnd() * .4)), genTaken: sp.site.gen && rnd() < .3 };
}
// what the screens ask each week: previews of every march, shields, generators, commanders
function extras(war) {
  const pv = [];
  for (const a of war.armies) for (const to of PW.reach(war, a)) pv.push([a.id, to, PW.preview(war, a, to)]);
  return { pv, odds: Object.keys(war.provs).map(id => PW.oddsAt(war, id)), cityAtt: PW.cityShields(war, 'att'), cityDef: PW.cityShields(war, 'def'),
    gens: [PW.gensUp(war, 'att'), PW.gensUp(war, 'def'), PW.gensHeld(war, 'att'), PW.gensHeld(war, 'def')], cmdrs: [PW.cmdrsOf(war, 'att'), PW.cmdrsOf(war, 'def')],
    sky: Object.keys(war.provs).map(id => PW.skyToll(war, id)), orbitBy: PW.orbitBy(war) ?? null };
}

const lines = [];
const t0 = Date.now();
// the legate's plan and its forecast for each variant (suggestPlan plays 28 plans × 30 wars)
const head = { variants: VARIANTS.map(v => ({ ...v })), plans: [], forecasts: [], provMap: Buffer.from(PW.provMap('mercury', 96, 48)).toString('hex'),
  // the tuning tables, and every decimal literal written in planet_war.gd with the value JavaScript gives its text (GDScript
  // does not round long literals correctly: claude/godot-trial.md)
  tables: { TUNE: PW.TUNE, HOLD: PW.HOLD, WALL: PW.WALL, LEGION: PW.LEGION, LANDING: PW.LANDING, FIT: PW.FIT, SHIELD: PW.SHIELD, STAND: PW.STAND, LEVY: PW.LEVY,
    FORECAST: PW.FORECAST, FIELD_SCALE: PW.FIELD_SCALE, CMDR_T: PW.CMDR_T, AI_PLANET: PW.AI_PLANET, MAPS: PW.MAPS },
  literals: Object.fromEntries([...new Set(readFileSync(path.join(here, '../rules/planet_war.gd'), 'utf8').split('\n').filter(l => !/^\s*#/.test(l)).map(l => l.replace(/"[^"]*"/g, '')).join('\n')
    .match(/(?<![\w.])(?:\d+\.\d+(?:e[+-]?\d+)?|\d+e[+-]?\d+)(?![\w.])/g))].map(t => [t, enc(+t)])) };
for (const v of VARIANTS) { const plan = PW.suggestPlan(v.spec); head.plans.push(plan); head.forecasts.push(PW.forecast(v.spec, plan, 50)); }
lines.push(JSON.stringify(enc({ head })));

for (let s = 1; s <= SEEDS; s++) {
  const vi = (s - 1) % VARIANTS.length, v = VARIANTS[vi];
  Math.random = rng(s * 104729 + 7); // the rules fall back to Math.random in a few places: seeded here, and in Godot
  const rnd = rng(s * 7919 + 13), war = PW.newWar(v.spec);
  const plan = head.plans[vi].map((x, i) => ({ ...x, ...(v.cmdrs && i === 0 ? { cmdrs: v.cmdrs, gens: v.gens } : {}) }));
  const att = PW.standIn, def = v.ai === 'aidef' ? (w, sd) => PW.aiPlanet(w, sd, { defend: true }) : PW.standIn;
  const weeks = [];
  let logN = 0;
  const snap = extra => { const { log, ...rest } = war; weeks.push(enc({ war: rest, log: log.slice(logN), ...extra })); logN = log.length; };
  const fought = () => { const specs = []; for (const b of war.pending.slice()) { const sp = PW.battleSpec(war, b.prov); specs.push(sp); PW.settle(war, b.prov, synth(sp, rnd)); } return specs; };
  const landed = PW.land(war, plan, rnd, { defer: v.mode === 'fought' });
  const specs0 = v.mode === 'fought' ? fought() : [];
  PW.weekEnd(war);
  const extra0 = { landed, specs: specs0, x: extras(war) };
  if (vi === 2) { extra0.fw = PW.forecastWar(war, null, 8); extra0.assign = PW.assign(war, 'a2', war.armies.find(a => a.side === 'att')?.id ?? -1); }
  snap(extra0);
  while (!war.over && war.week < 40) {
    let orbit = true;
    if (v.weather) { orbit = war.week % 3 !== 1; war.dark = { def: war.week % 4 === 2 }; if (war.week === 5) war.orbitBy = null; if (war.week === 7) delete war.orbitBy; }
    let specs = [];
    if (v.mode === 'tick') PW.weekTick(war, { ai: { att, def }, rnd, orbit });
    else { PW.weekMoves(war, { ai: { att, def }, orbit }); specs = fought(); PW.weekEnd(war); }
    snap({ specs, x: extras(war) });
  }
  lines.push(JSON.stringify({ s, v: vi, weeks }));
}
writeFileSync(OUT, lines.join('\n') + '\n');
console.log(`${SEEDS} wars written to ${OUT} in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
