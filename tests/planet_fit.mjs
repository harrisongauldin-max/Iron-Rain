// Planet maps M2b: fit the planet war's auto-resolve to the fought province battles (claude/planet-maps.md).
//   node tests/planet_fit.mjs run [--seeds 3] [--from 1] [--part 0/2] [--mode field|drop] [--out /tmp/fit.jsonl] [--types ladon,tyche] [--ratios .7,1,1.4]
//       fights province battles headless with ground.js, each at a ratio of men (the side coming to take the
//       province against the holder), with both sides' quality at 1, and writes one JSON line per battle
//   node tests/planet_fit.mjs fit file.jsonl [...]
//       fits the logistic the auto-resolve uses: P(taker wins) = 1 / (1 + exp(-(ln(ratio) - ln(H_type)) / s)),
//       with one holder factor H for each kind of province and one slope s; and the losses (winner, loser)
//   node tests/planet_fit.mjs check file.jsonl [...]
//       compares the fought results with what planetwar.js's auto-resolve says now: pooled and by province; for battles
//       run with --gen 1 (a lit city shield, its generator one of the places to take), also how often the taker held the
//       generator in a battle it lost, against the auto-resolve's chance (SHIELD.genFall × its odds)
//   node tests/planet_fit.mjs        (no command; CI) the shield rules on the planet map, checked step by step: city
//       shields by level, Rains outside a shield, orbital fire and support, the generator taken or wrecked, field
//       generators set up, packed, lost and taken, the hooks the campaign reads; then the generator in the field battle
import { readFileSync, appendFileSync } from 'fs';
import * as PW from '../js/planetwar.js';

const argv = process.argv.slice(2), cmd = argv[0];
const arg = (k, d) => { const i = argv.indexOf('--' + k); return i > 0 ? argv[i + 1] : d; };
const TYPES = { // the province, and the Fortress level that sets its walls
  ladon: ['ladon', 0], jungles: ['jungles', 0], highlands: ['highlands', 0], keryx: ['keryx', 0], heliopolis: ['heliopolis', 0], tyche: ['tyche', 0], 'heliopolis-w1': ['heliopolis', 2] };
const HOLD = 1500; // the holder's troops (15,000 men on the field)

// taker 'att': the legions come to take a province the garrison holds (the usual case); 'def': the garrison comes to
// take back a province the legions hold (no starShells on its side)
function battle(type, ratio, mode, taker = 'att', gen = false) {
  const [prov, fort] = TYPES[type];
  const war = PW.newWar({ world: 'mercury', by: 'rep', def: 'soc', troops: 0, garrison: 0, fort, gun: 0, shield: gen ? 3 : 0, barracks: 0, loyalty: 50 });
  war.attQ = 1; war.defQ = 1; war.orbit = false; // the field is fitted alone: the qualities it doesn't model (and the fleet's support) are multiplied in on both paths
  const hold = taker === 'att' ? 'def' : 'att'; war.provs[prov].own = hold;
  war.armies = [{ id: 9001, side: hold, prov, men: HOLD, cmdrs: [] }, { id: 9002, side: taker, prov, men: Math.round(HOLD * ratio), cmdrs: [] }];
  war.pending = [{ prov, kind: mode === 'drop' ? 'landing' : 'field' }];
  if (gen) war.provs[prov].sh = { own: hold, down: false }; // a lit shield over the holder: its generator is one of the places to take
  return { war, prov };
}

if (cmd === 'run') {
  const { runHeadless } = await import('../js/ground.js');
  const seeds = +arg('seeds', 3), [pi, pn] = arg('part', '0/1').split('/').map(Number), mode = arg('mode', 'field'), out = arg('out', '/tmp/planet_fit.jsonl');
  const types = arg('types', Object.keys(TYPES).join(',')).split(','), ratios = arg('ratios', '.7,1,1.4,2,2.8,4').split(',').map(Number);
  let k = 0;
  const from = +arg('from', 1); // a check on fresh seeds: --from 4
  for (const type of types) for (const ratio of ratios) for (let seed = from; seed < from + seeds; seed++) {
    if (k++ % pn !== pi) continue;
    const taker = arg('taker', 'att'), gen = arg('gen', '0') === '1', { war, prov } = battle(type, ratio, mode, taker, gen), spec = PW.battleSpec(war, prov), t0 = Date.now();
    const r = runHeadless(spec, seed * 101 + Math.round(ratio * 10));
    const row = { type, ratio, seed, mode, taker, ...(gen ? { gen: true, genTaken: !!r.genTaken } : {}), won: r.won, lf: 1 - r.attLeft / Math.max(1, r.att0), lh: 1 - r.defLeft / Math.max(1, r.def0), t: Math.round(r.t), why: r.why, ms: Date.now() - t0 };
    appendFileSync(out, JSON.stringify(row) + '\n'); console.log(JSON.stringify(row));
  }
} else if (cmd === 'fit' || cmd === 'check') {
  const rows = argv.slice(1).filter(f => !f.startsWith('--')).flatMap(f => readFileSync(f, 'utf8').trim().split('\n').map(l => JSON.parse(l)));
  const types = [...new Set(rows.map(r => r.type))];
  if (cmd === 'fit') {
    // maximum likelihood on a grid: s, then each holder factor
    const ll = (s, H) => rows.reduce((a, r) => { const p = 1 / (1 + Math.exp(-(Math.log(r.ratio) - Math.log(H[r.type])) / s)), q = Math.min(1 - 1e-6, Math.max(1e-6, p)); return a + (r.won ? Math.log(q) : Math.log(1 - q)); }, 0);
    let best = null;
    for (let s = .1; s <= .8; s += .02) { const H = {}; for (const t of types) { let bh = 1, bl = -Infinity; for (let h = .4; h <= 6; h *= 1.02) { const L = rows.filter(r => r.type === t).reduce((a, r) => { const p = 1 / (1 + Math.exp(-(Math.log(r.ratio) - Math.log(h)) / s)), q = Math.min(1 - 1e-6, Math.max(1e-6, p)); return a + (r.won ? Math.log(q) : Math.log(1 - q)); }, 0); if (L > bl) { bl = L; bh = h; } } H[t] = bh; }
      const L = ll(s, H); if (!best || L > best.L) best = { s, H, L }; }
    console.log(`battles ${rows.length}; slope s = ${best.s.toFixed(2)}; log-likelihood ${best.L.toFixed(1)}`);
    for (const t of types) { const R = rows.filter(r => r.type === t); console.log(`  ${t.padEnd(14)} holder factor ${best.H[t].toFixed(2)}   (${R.length} battles; taker won ${R.filter(r => r.won).length})`); }
    // losses: winner and loser, against the power ratio (winner / loser), in the shape fight() uses
    const L = rows.map(r => { const pw = r.won ? r.ratio / best.H[r.type] : best.H[r.type] / r.ratio; return { k: 1 / pw, lw: r.won ? r.lf : r.lh, ll: r.won ? r.lh : r.lf }; });
    const lossW = L.reduce((a, x) => a + x.lw, 0) / L.reduce((a, x) => a + x.k, 0), lossL = L.reduce((a, x) => a + (x.ll - .1 * x.k), 0) / L.length;
    console.log(`  losses: winner ≈ ${lossW.toFixed(2)} × (loser's power / winner's), loser ≈ ${lossL.toFixed(2)} + .1 × that (means: winner ${(L.reduce((a, x) => a + x.lw, 0) / L.length).toFixed(2)}, loser ${(L.reduce((a, x) => a + x.ll, 0) / L.length).toFixed(2)})`);
  } else if (cmd === 'check') {
    const G = rows.filter(r => r.gen); if (G.length) { // the generator: held in a lost battle, field against auto (SHIELD.genFall × the taker's odds)
      const L = G.filter(r => !r.won), pa = L.reduce((a, r) => { const { war, prov } = battle(r.type, r.ratio, r.mode, r.taker, true), p = r.taker === 'def' ? 1 - PW.oddsAt(war, prov) : PW.oddsAt(war, prov); return a + PW.SHIELD.genFall * p; }, 0);
      console.log(`the generator: in ${L.length} lost battles the taker held it ${L.filter(r => r.genTaken).length} times (${(100 * L.filter(r => r.genTaken).length / Math.max(1, L.length)).toFixed(0)}%); the auto-resolve expects ${(100 * pa / Math.max(1, L.length)).toFixed(0)}% (SHIELD.genFall ${PW.SHIELD.genFall}); in ${G.length - L.length} won battles, held ${G.filter(r => r.won && r.genTaken).length} times`); }
    // what the auto-resolve says for each battle now, against what the field did
    let sumP = 0, sumW = 0; const by = {};
    for (const r of rows) { const { war, prov } = battle(r.type, r.ratio, r.mode, r.taker, r.gen), p = r.taker === 'def' ? 1 - PW.oddsAt(war, prov) : PW.oddsAt(war, prov); sumP += p; sumW += r.won ? 1 : 0; const b = by[r.type] = by[r.type] || { p: 0, w: 0, n: 0 }; b.p += p; b.w += r.won ? 1 : 0; b.n++; }
    const se = Math.sqrt(rows.reduce((a, r) => { const { war, prov } = battle(r.type, r.ratio, r.mode, r.taker, r.gen), p = r.taker === 'def' ? 1 - PW.oddsAt(war, prov) : PW.oddsAt(war, prov); return a + p * (1 - p); }, 0)) / rows.length;
    console.log(`battles ${rows.length}: the field's takers won ${(100 * sumW / rows.length).toFixed(1)}%, the auto-resolve expects ${(100 * sumP / rows.length).toFixed(1)}% (±${(100 * se * 2).toFixed(1)} at 2 sd)`);
    for (const t in by) console.log(`  ${t.padEnd(14)} field ${(100 * by[t].w / by[t].n).toFixed(0).padStart(3)}%   auto ${(100 * by[t].p / by[t].n).toFixed(0).padStart(3)}%   (${by[t].n})`);
    const bins = [[0, .25], [.25, .5], [.5, .75], [.75, 1.01]];
    for (const [a, b] of bins) { const R = rows.filter(r => { const { war, prov } = battle(r.type, r.ratio, r.mode, r.taker, r.gen), p = r.taker === 'def' ? 1 - PW.oddsAt(war, prov) : PW.oddsAt(war, prov); r.p = p; return p >= a && p < b; }); if (R.length) console.log(`  auto ${Math.round(a * 100)}–${Math.round(Math.min(1, b) * 100)}%: field ${(100 * R.filter(r => r.won).length / R.length).toFixed(0)}%, auto ${(100 * R.reduce((x, r) => x + r.p, 0) / R.length).toFixed(0)}% (${R.length})`); }
  }
}
else if (!cmd || cmd === 'rules') {
  // the shield rules (S-G), step by step, on Mercury; then the generator as a place to take in a fought battle
  const fails = [], ok = (c, what) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${what}`); if (!c) fails.push(what); };
  const W = (shield, more = {}) => PW.newWar({ world: 'mercury', by: 'rep', def: 'soc', troops: 8000, garrison: 5720, fort: 0, gun: 1, shield, barracks: 1, loyalty: 50, ...more });
  const men = (w, sd, prov) => w.armies.reduce((n, a) => n + (a.side === sd && a.prov === prov ? a.men : 0), 0), seq = () => { let s = 7; return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296; };
  // city shields by the Array's level
  const lv = L => ['tyche', 'heliopolis', 'keryx', 'borw', 'ladon'].map(id => PW.coverOf(W(L), 'def', id) === 'city' ? 1 : 0).join('');
  ok(lv(0) === '00000' && lv(1) === '10000' && lv(2) === '11000' && lv(3) === '11110', `city shields by level: 0 ${lv(0)}, 1 ${lv(1)}, 2 ${lv(2)}, 3 ${lv(3)} (Tyche, Heliopolis, Keryx, Borealis West, Ladon)`);
  { const w = W(1); w.shieldLit = 0; ok(PW.coverOf(w, 'def', 'tyche') === null, 'a dark level gives no cover (war.shieldLit)'); }
  // a Rain on a shielded city comes down outside it; one on open ground fights at once
  { const w = W(1), r = PW.land(w, [{ prov: 'tyche', troops: 3000 }, { prov: 'ladon', troops: 3000 }], seq(), { defer: true }), a = w.armies.find(x => x.side === 'att' && x.prov === 'tyche');
    ok(!!a && a.outside && !w.pending.some(b => b.prov === 'tyche') && w.pending.some(b => b.prov === 'ladon'), 'a Rain on Tyche under its shield comes down outside it, with no battle that week; on Ladon it fights');
    ok(r.find(x => x.prov === 'tyche').lost > 0, 'the railguns still take their toll of the Rain outside the shield'); }
  // orbital fire and support
  { const w = W(1), j0 = men(w, 'def', 'jungles'), t0 = men(w, 'def', 'tyche'); w.orbitBy = 'att'; PW.weekEnd(w);
    ok(Math.abs(men(w, 'def', 'jungles') - Math.round(j0 * (1 - PW.SHIELD.fire))) <= 1, `orbital fire: the jungles' garrison ${j0} → ${men(w, 'def', 'jungles')} (${PW.SHIELD.fire * 100}% a week)`);
    ok(men(w, 'def', 'tyche') >= t0, `none on Tyche under its shield (${t0} → ${men(w, 'def', 'tyche')}, with its recruits)`);
    w.orbitBy = null; const j1 = men(w, 'def', 'jungles'); PW.weekEnd(w); ok(men(w, 'def', 'jungles') >= j1, 'no fire when nobody holds the orbit');
    w.orbitBy = 'att'; ok(Math.abs(PW.qual(w, 'att', 'ladon') / w.attQ - PW.SHIELD.support) < 1e-9 && Math.abs(PW.qual(w, 'att', 'tyche') / w.attQ - 1) < 1e-9, 'fire support ×1.2 on open ground, none against a shielded city'); }
  // field generators: set up the week after, packed to march, dark when unpaid, the campaign's counts
  { const w = W(0); PW.land(w, [{ prov: 'ladon', troops: 6000, gens: 2 }], seq()); const a = w.armies.find(x => x.side === 'att' && x.prov === 'ladon');
    ok(!!a && PW.gensHeld(w, 'att') === 2 && PW.gensUp(w, 'att') === 0 && PW.coverOf(w, 'att', 'ladon') === null, 'field generators land with the Rain, not yet set up');
    if (a) { w.week = 1; ok(PW.gensUp(w, 'att') === 2 && PW.coverOf(w, 'att', 'ladon') === 'field', 'set up the week after: they cover the army');
      w.dark = { att: true, def: false }; ok(PW.coverOf(w, 'att', 'ladon') === null, 'dark for want of He-3: no cover (war.dark)'); w.dark = { att: false, def: false };
      const to = PW.reach(w, a)[0]; PW.order(w, a.id, to); PW.weekMoves(w, { ai: { att: () => [], def: () => [] } }); const b = w.armies.find(x => x.side === 'att' && x.gens);
      ok(!!b && PW.coverOf(w, 'att', b.prov) === null && PW.gensHeld(w, 'att') === 2, 'packed up to march: no cover that week'); } }
  { const w = W(0, { defGens: 1 }), g = w.armies.find(a => a.side === 'def' && a.gens); ok(!!g && PW.coverOf(w, 'def', g.prov) === 'field', `the garrison's field generator stands over its biggest post (${g && g.prov})`); }
  // the city generator: wrecked if the side that came to take it held it and lost; captured with the province
  { const w = W(1); w.armies.push({ id: 9100, side: 'att', prov: 'tyche', men: 4000, cmdrs: [] }); w.pending = [{ prov: 'tyche', kind: 'field' }];
    PW.settle(w, 'tyche', { won: false, att0: 4000, attLeft: 1500, def0: 3000, defLeft: 2200, genTaken: true });
    ok(w.provs.tyche.own === 'def' && w.provs.tyche.sh.down && PW.coverOf(w, 'def', 'tyche') === null, 'held in a lost assault: the generator is wrecked, the shield down for good'); }
  { const w = W(1); w.armies.push({ id: 9100, side: 'att', prov: 'tyche', men: 8000, cmdrs: [] }); w.pending = [{ prov: 'tyche', kind: 'field' }];
    PW.settle(w, 'tyche', { won: true, att0: 8000, attLeft: 6000, def0: 3000, defLeft: 0, genTaken: true });
    ok(w.provs.tyche.own === 'att' && PW.coverOf(w, 'att', 'tyche') === 'city', 'taken with the province: the shield now covers the legions'); }
  { const w = W(0); w.armies.push({ id: 9100, side: 'att', prov: 'tyche', men: 8000, cmdrs: [] }); w.pending = [{ prov: 'tyche', kind: 'field' }];
    PW.settle(w, 'tyche', { won: true, att0: 8000, attLeft: 6000, def0: 3000, defLeft: 0 }); ok(PW.coverOf(w, 'att', 'tyche') === null, 'a shield never lit stays dark when taken'); }
  { const w = W(0); w.armies.push({ id: 9100, side: 'att', prov: 'ladon', men: 9000, cmdrs: [] }); const d = w.armies.find(a => a.side === 'def' && a.prov === 'ladon'); d.gens = 3; d.genWk = -1; w.pending = [{ prov: 'ladon', kind: 'field' }];
    PW.settle(w, 'ladon', { won: true, att0: 9000, attLeft: 8000, def0: 600, defLeft: 0 }); const kept = PW.gensHeld(w, 'def'), took = PW.gensHeld(w, 'att');
    ok(kept === 0 && took <= 3, `the province falls: the garrison's field generators are lost (the legions took ${took} of 3)`); }
  // the battle's spec, and the generator in a fought battle
  { const w = W(1); w.armies.push({ id: 9100, side: 'att', prov: 'tyche', men: 6000, cmdrs: [] }); w.pending = [{ prov: 'tyche', kind: 'field' }]; const sp = PW.battleSpec(w, 'tyche');
    ok(sp.site.gen === true && sp.shield.city === 'def' && sp.shield.support === 1, 'battleSpec: the generator is a place to take, the city shield over the garrison, no fire support');
    const { runHeadless } = await import('../js/ground.js'), t0 = Date.now(), r = runHeadless(sp, 11, +arg('maxT', 900)), gs = r.sites.find(s => s.gen);
    ok(!!gs && /shield/i.test(gs.name) && typeof r.genTaken === 'boolean' && (gs.own !== 0 || r.genTaken), `the fought battle: ${gs ? gs.name : 'no generator site'}, ${r.genTaken ? 'taken' : 'held'} (${r.won ? 'the legions won' : 'the garrison held'}, ${Math.round((Date.now() - t0) / 1000)} s)`); }
  console.log(fails.length ? `FAIL: ${fails.length} of the shield rules` : 'PASS: the shield rules'); if (fails.length) process.exit(1);
}
