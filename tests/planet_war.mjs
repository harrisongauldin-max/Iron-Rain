// Planet wars, played headless (ground battles chat; claude/planet-maps.md, claude/shields.md).
// Plays whole wars for Mercury in week 1 of the Republic campaign (8,072 troops against a garrison of 5,720, Fortress 0,
// one gun, no shield lit, barracks 1) under several landing plans. The targets (PD, 1 Dec): the legate's plan wins
// 55–80% against aiPlanet defending, with the stand-in or aiPlanet commanding the legions, and the forecast agrees
// with the stand-in's result within 5 points; the forecast's war lasts about 3–8 weeks; plans give different results.
//   node tests/planet_war.mjs [--seeds 400] [--pdseeds 120] [--aiseeds 40] [--troops 8072] [--garrison 5720] [--fort 0] [--gun 1] [--shield 0] [--def 3.45]
import { pathToFileURL } from 'url';
import { fileURLToPath } from 'url';
import path from 'path';
const here = path.dirname(fileURLToPath(import.meta.url));
const PW = await import(pathToFileURL(path.join(here, '../js/planetwar.js')).href);
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? +process.argv[i + 1] : d; };
if (process.argv.includes('--def')) PW.TUNE.def = arg('def', PW.TUNE.def);
const seeds = arg('seeds', 400), T = arg('troops', 8072), G = arg('garrison', 5720);
const spec = { world: 'mercury', by: 'rep', def: 'soc', troops: T, garrison: G, fort: arg('fort', 0), gun: arg('gun', 1), shield: arg('shield', 0), barracks: arg('barracks', 1), loyalty: arg('loyalty', 50) };
const rng = s => () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
const PLANS = {
  'all on Heliopolis': [['heliopolis', 1]],
  'all on Tyche': [['tyche', 1]],
  'Ladon and the highlands': [['ladon', .5], ['highlands', .5]],
  'four zones': [['ladon', .25], ['highlands', .25], ['jungles', .25], ['keryx', .25]],
  'Heliopolis and Ladon': [['heliopolis', .6], ['ladon', .4]],
  'far side first': [['borw', .6], ['bore', .4]],
};
// the legate's plan: suggestPlan's best (decision 10: it must win 55–80%; it's the plan the computer's Rain and the
// player's "Legate's plan" button both use)
const LEG = PW.suggestPlan(spec); PLANS["the legate's plan (" + LEG.map(x => x.prov).join(' + ') + ')'] = LEG.map(x => [x.prov, x.troops / T]);
export const AI_PLAN = Object.keys(PLANS).at(-1);
const out = {};
for (const [name, shares] of Object.entries(PLANS)) {
  let won = 0, weeks = 0, n = 0, lost = 0, maxW = 0;
  for (let s = 1; s <= seeds; s++) {
    const rnd = rng(s * 7919 + 13), war = PW.newWar(spec);
    PW.land(war, shares.map(([prov, k]) => ({ prov, troops: Math.round(T * k) })), rnd); PW.weekEnd(war);
    while (!war.over && war.week < 40) PW.weekTick(war, { ai: { att: PW.standIn, def: PW.standIn }, rnd });
    const o = war.over || { won: 'def', week: 40 };
    if (o.won === 'att') won++; weeks += o.week; n++; maxW = Math.max(maxW, o.week); lost += war.land0 - PW.menOf(war, 'att');
  }
  out[name] = { win: won / n, weeks: weeks / n, maxW, attLost: Math.round(lost / n) };
  console.log(`${name.padEnd(26)} attacker wins ${(won / n * 100).toFixed(0).padStart(3)}%  mean ${(weeks / n).toFixed(1)} weeks (max ${maxW})  troops lost ${Math.round(lost / n)}`);
}
// M2b: what the levies (decision 7) and a commander (decision 6) do to the AI's plan, and the fought-battle path
{ let lev = 0, wonC = 0; const C = { id: 'c', name: 'A Praetor', ar: 1.12, t: ['tactician'] };
  for (let s = 1; s <= seeds; s++) { const rnd = rng(s * 7919 + 13), war = PW.newWar(spec), sh = PLANS[AI_PLAN];
    PW.land(war, sh.map(([prov, k], i) => ({ prov, troops: Math.round(T * k), cmdrs: i === 0 ? [C] : [] })), rnd); PW.weekEnd(war);
    while (!war.over && war.week < 40) PW.weekTick(war, { ai: { att: PW.standIn, def: PW.standIn }, rnd });
    if (war.over && war.over.won === 'att') wonC++; lev += war.levied; }
  console.log(`\nwith a commander (+12% strength) on the main landing: ${(wonC / seeds * 100).toFixed(0)}% (without: ${(out[AI_PLAN].win * 100).toFixed(0)}%); levies raised, mean ${Math.round(lev / seeds)} troops a war`);
  // the steps of a week, with one battle settled from a (made-up) fought result: the verdict must land on the map
  const war = PW.newWar(spec); PW.land(war, [{ prov: 'ladon', troops: 3000 }], rng(5), { defer: true });
  const p0 = war.pending.length, sp = PW.battleSpec(war, 'ladon');
  PW.settle(war, 'ladon', { won: true, att0: sp.att.total, attLeft: sp.att.total * .8, def0: sp.def.men, defLeft: sp.def.men * .1 });
  const fine = p0 === 1 && !war.pending.length && war.provs.ladon.own === 'att' && Math.abs(PW.menOf(war, 'att') - 2400) < 2 && sp.mode === 'drop' && sp.att.total === Math.round(3000 * 10 * PW.qual(war, 'att', 'ladon'));
  console.log(`a deferred landing, settled from a fought result: ${fine ? 'ok' : 'WRONG'} (pending ${p0}, Ladon ${war.provs.ladon.own}, legions ${PW.menOf(war, 'att')})`);
  if (!fine) process.exitCode = 1; }
// M3-AI: aiPlanet against the stand-in, on both sides, under every plan above. The same seeds for all three pairings.
// It must beat the stand-in by 10 points or more attacking and 3 defending (the stand-in defends much as aiPlanet does since PD), over all the plans, and do no worse in any
// one plan than the wars' noise (8 points at 60 wars, 10 at 40; Ladon and the highlands, 42% v 38% here, is 37.5% v 48% over 200 wars).
// --aiseeds sets the wars a plan (40 by default: aiPlanet plays every week out a dozen times)
let aiOk = true;
if (PW.aiPlanet) { const aseeds = arg('aiseeds', 40), tot = { SS: 0, AS: 0, SA: 0 }; let n = 0;
  console.log(`\naiPlanet against the stand-in (${aseeds} wars a plan; attacker's wins: stand-in v stand-in · aiPlanet attacking · aiPlanet defending)`);
  for (const [name, shares] of Object.entries(PLANS)) { const r = {};
    for (const [k, att, def] of [['SS', PW.standIn, PW.standIn], ['AS', PW.aiPlanet, PW.standIn], ['SA', PW.standIn, (w, sd) => PW.aiPlanet(w, sd, { defend: true })]]) { let won = 0, wk = 0; // defending: on in the campaign since PD (AI_PLANET.defend)
      for (let s = 1; s <= aseeds; s++) { const rnd = rng(s * 7919 + 13), war = PW.newWar(spec); PW.land(war, shares.map(([prov, k]) => ({ prov, troops: Math.round(T * k) })), rnd); PW.weekEnd(war);
        while (!war.over && war.week < 40) PW.weekTick(war, { ai: { att, def }, rnd }); if (war.over && war.over.won === 'att') won++; wk += war.over ? war.over.week : 40; }
      r[k] = won / aseeds; r[k + 'w'] = wk / aseeds; tot[k] += won / aseeds; }
    n++; const tol = aseeds >= 60 ? .08 : .1, fine = r.AS >= r.SS - tol && r.SA <= r.SS + tol; if (!fine) aiOk = false;
    console.log(`${name.padEnd(26)} ${(r.SS * 100).toFixed(0).padStart(3)}% · ${(r.AS * 100).toFixed(0).padStart(3)}% (${r.ASw.toFixed(1)} wk) · ${(r.SA * 100).toFixed(0).padStart(3)}% (${r.SAw.toFixed(1)} wk)  ${fine ? '' : '<- worse than the stand-in'}`); }
  const up = (tot.AS - tot.SS) / n, down = (tot.SS - tot.SA) / n; if (up < .1 || down < .03) aiOk = false; // PD made the stand-in defend more as aiPlanet does, so the gap there is smaller
  console.log(`aiPlanet attacking: +${(up * 100).toFixed(0)} points on average; defending: −${(down * 100).toFixed(0)} points for the attacker.  ${aiOk ? 'PASS' : 'FAIL'}`); }
// PD: the legate's plan against aiPlanet defending, the legions commanded by the stand-in (the player who gives no
// orders) and by aiPlanet (a player who commands well); and the forecast, which plays the stand-in on both sides
const pd = {}, pseeds = arg('pdseeds', 120), AD = (w, sd) => PW.aiPlanet(w, sd, { defend: true }), LP = LEG.map(x => ({ prov: x.prov, troops: x.troops }));
for (const [k, att] of [['standIn', PW.standIn], ['aiPlanet', PW.aiPlanet]]) { let won = 0, wk = 0;
  for (let s = 1; s <= pseeds; s++) { const rnd = rng(s * 7919 + 13), war = PW.newWar(spec); PW.land(war, LP, rnd); PW.weekEnd(war);
    while (!war.over && war.week < 40) PW.weekTick(war, { ai: { att, def: AD }, rnd }); if (war.over && war.over.won === 'att') won++; wk += war.over ? war.over.week : 40; }
  pd[k] = { win: won / pseeds, weeks: wk / pseeds }; }
const fc = PW.forecast(spec, LP, 400);
console.log(`\nthe legate's plan against aiPlanet defending (${pseeds} wars): commanded by the stand-in ${(pd.standIn.win * 100).toFixed(0)}% (${pd.standIn.weeks.toFixed(1)} weeks), by aiPlanet ${(pd.aiPlanet.win * 100).toFixed(0)}% (${pd.aiPlanet.weeks.toFixed(1)} weeks); the forecast ${(fc.win * 100).toFixed(0)}% (${fc.weeks.toFixed(1)} weeks)`);
const wins = Object.values(out).map(o => o.win), spread = Math.max(...wins) - Math.min(...wins), inR = x => x >= .55 && x <= .8;
const ok = inR(pd.standIn.win) && inR(pd.aiPlanet.win) && Math.abs(fc.win - pd.standIn.win) <= .05 && fc.weeks >= 3 && fc.weeks <= 8 && spread >= .15 && aiOk;
console.log(`${AI_PLAN}: ${(pd.standIn.win * 100).toFixed(0)}% / ${(pd.aiPlanet.win * 100).toFixed(0)}% against aiPlanet, forecast ${(fc.win * 100).toFixed(0)}% in ${fc.weeks.toFixed(1)} weeks; plans range ${(spread * 100).toFixed(0)} points.  ${ok ? 'PASS' : 'FAIL'}`);
process.exit(ok && !process.exitCode ? 0 : 1);
