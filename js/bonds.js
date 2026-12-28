// Bonds: what the commanders of one power think of each other. Officers who win together grow close; one who is
// replaced, passed over or blamed for a defeat remembers whose fault it was. The books' characters start with the
// friendships and the quarrels they have there.
//
// A bond is one number per pair, -100 to 100, with the reasons behind it. What it does:
//   - fleets of friends fighting side by side are stronger, fleets of rivals weaker (camp.js sidesOf, battle.js);
//   - a friend killed or taken is avenged: the survivor fights harder against whoever did it, for ten weeks;
//   - friends nearby, friends in chains and a friend on the throne all move an officer's loyalty (command.js loyParts);
//   - in a battle fought on the map, a commander goes to a friend's help and fights like a fury when one dies;
//   - cards: a feud to settle, the credit for a victory to give, a friend to bring home (story.js EVENTS).
// Both sides live by the same rules, the AI's officers included. Rivals of the player's among the enemy are rivals.js.
import * as K from './camp.js';
import * as CM from './command.js';
import * as P from './politics.js';
import * as RU from './rulers.js';
import * as ST from './story.js';
import { bodyOf } from './solar.js';
import { S } from './state.js';
import * as CO from './comms.js';

const rnd = Math.random, clamp = (v, a, b) => v < a ? a : v > b ? b : v, pickOne = a => a[Math.floor(rnd() * a.length)];
const C = () => K.C;
export const SWORN = 60, FRIEND = 25, RIVAL = -25, FEUD = -60;
export const level = v => v >= SWORN ? 'sworn' : v >= FRIEND ? 'friend' : v <= FEUD ? 'feud' : v <= RIVAL ? 'rival' : null;
export const LEVEL = {
  sworn:  { name: 'Sworn', phrase: 'are sworn to each other', mul: .06, loy: 8 },
  friend: { name: 'Friends', phrase: 'are friends', mul: .03, loy: 5 },
  rival:  { name: 'At odds', phrase: 'are at odds', mul: -.03, loy: -5 },
  feud:   { name: 'Feud', phrase: 'have a feud', mul: -.06, loy: -8 },
};
export const MAX_MUL = .1, VENGE_MUL = .06, VENGE_T = 10;
// how the war's own people stand with each other as it opens
const LORE = [
  ['Darrow', 'Sevro', 85, 'Brothers in all but blood since the Institute'],
  ['Sevro', 'Victra', 90, 'Husband and wife'],
  ['Darrow', 'Victra', 60, 'Friends through every betrayal'],
  ['Darrow', 'Orion', 70, 'He gave her the Pax, and she has flown for him since'],
  ['Darrow', 'Kavax', 55, 'Kavax stood by the Rising'],
  ['Darrow', 'Thraxa', 50, 'One of his Howlers'],
  ['Sevro', 'Thraxa', 60, 'Howlers'],
  ['Kavax', 'Thraxa', 90, 'Father and daughter'],
  ['Kavax', 'Daxo', 90, 'Father and son'],
  ['Thraxa', 'Daxo', 75, 'Sister and brother'],
  ['Darrow', 'Virginia', 85, 'Husband and wife'],
  ['Kavax', 'Virginia', 85, 'He loves her as a daughter'],
  ['Sevro', 'Virginia', 60, 'Friends since the Institute'],
  ['Victra', 'Virginia', 45, 'Friends, and mothers in the same war'],
  ['Daxo', 'Virginia', 70, 'Her oldest ally in the Senate'],
  ['Darrow', 'Dancer', -15, 'Dancer raised him to the war, and now wants it ended'],
  ['Magnus', 'Atalantia', 65, 'Father and daughter'],
  ['Magnus', 'Ajax', 45, 'The Ash Lord’s grandson'],
  ['Atalantia', 'Ajax', 50, 'Her dead sister’s son'],
  ['Atalantia', 'Kalindora', 30, 'Friends as girls. What they did for Octavia lies between them'],
  ['Atalantia', 'Valeria', -30, 'Grimmus and Carthii each want Venus'],
  ['Ajax', 'Atlas', -35, 'The father who was never there'],
  ['Ajax', 'Valeria', -25, 'Grimmus and Carthii each want Venus'],
  ['Romulus', 'Diomedes', 80, 'Father and son'],
  ['Romulus', 'Dido', 45, 'Husband and wife, divided over the war'],
  ['Romulus', 'Seraphina', 30, 'Father and daughter, and they quarrel'],
  ['Diomedes', 'Seraphina', 75, 'Brother and sister'],
  ['Dido', 'Diomedes', 45, 'Mother and son. She wants the war, he wants the peace kept'],
  ['Dido', 'Seraphina', 75, 'Mother and daughter, of one mind on the war'],
];
// Houses that do not forgive each other: officers of theirs start further apart
const HOUSE_FEUD = [['grimmus', 'carthii'], ['carthii', 'votum'], ['raa', 'lux'], ['raa', 'codovan'], ['vox', 'mod']];
const LIKED = ['Served together as lancers', 'Came up through the same academy', 'One once pulled the other out of a burning hangar', 'Drinking companions'];
const DISLIKED = ['An old quarrel over a promotion', 'A duel one of them would not accept', 'A friend’s death each blames on the other', 'They have never been able to share a room'];

// ---------------------------------------------------------------- the record
const key = (a, b) => a.id < b.id ? a.id + '|' + b.id : b.id + '|' + a.id;
const book = () => C().bonds || (C().bonds = {});
export const byId = id => C().cmdrs.find(c => c.id === id) || null;
export const recOf = (a, b) => (a && b && a !== b && C().bonds && C().bonds[key(a, b)]) || null;
export const bondOf = (a, b) => { const r = recOf(a, b); return r ? r.v : 0; };
const alive = c => c && c.state !== 'dead' && c.owner !== 'neu';
const both = (a, b) => alive(a) && alive(b) && a.owner === b.owner;
const short = c => c.name.split(' ')[0];
function set(a, b, v, why) { book()[key(a, b)] = { v: clamp(v, -100, 100), base: v, log: why ? [{ t: 0, w: why, d: v }] : [] }; }
// something passed between them. quiet: no dispatch when it makes them friends or rivals
export function add(a, b, d, why, quiet) {
  if (!a || !b || a === b || !d || !both(a, b)) return null;
  const B = book(), k = key(a, b), r = B[k] || (B[k] = { v: 0, base: 0, log: [] }), l0 = level(r.v), v0 = r.v;
  r.v = clamp(r.v + d, -100, 100);
  if (why) { const e = r.log.find(x => x.w === why); if (e) { e.d += d; e.t = C().turn; } else r.log.unshift({ t: C().turn, w: why, d }); r.log.length = Math.min(r.log.length, 6); }
  const l1 = level(r.v), rose = l1 && l1 !== l0 && Math.abs(r.v) > Math.abs(v0);
  if (rose && !quiet && a.owner === C().player) K.note(`${a.name} and ${b.name} ${LEVEL[l1].phrase}${why ? `: ${why.charAt(0).toLowerCase() + why.slice(1)}` : ''}.`, r.v > 0 ? 'good' : 'bad');
  return { a: a.id, b: b.id, d, v: r.v, why, now: rose ? l1 : null };
}
// every bond of a commander that means something, strongest first, with officers of their own power
export function bondsOf(c) {
  if (!c || !C().bonds) return []; const out = [];
  for (const o of C().cmdrs) { if (o === c || !both(o, c)) continue; const r = recOf(c, o), l = r && level(r.v); if (l) out.push({ c: o, v: r.v, l, r }); }
  return out.sort((x, y) => Math.abs(y.v) - Math.abs(x.v));
}
export function pairsOf(f) {
  const L = C().cmdrs.filter(c => c.owner === f && alive(c)), out = [];
  for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) { const r = recOf(L[i], L[j]), l = r && level(r.v); if (l) out.push({ a: L[i], b: L[j], v: r.v, l, r }); }
  return out.sort((x, y) => y.v - x.v);
}
// a new officer already knows somebody: two of the corps, for better or worse
function meet(c) {
  c.met = true; if (c.owner === 'neu') return;
  const L = C().cmdrs.filter(o => o !== c && o.met && both(o, c) && !o.courtier && !recOf(o, c)).sort(() => rnd() - .5).slice(0, 2);
  for (const o of L) {
    const kin = c.name.split(' au ')[1] && c.name.split(' au ')[1] === o.name.split(' au ')[1], same = c.house && c.house === o.house, foe = HOUSE_FEUD.some(([x, y]) => (x === c.house && y === o.house) || (y === c.house && x === o.house));
    if (kin) { set(c, o, 35 + rnd() * 25, 'Of one family'); continue; }
    const v = (rnd() - .5) * 90 + (same ? 15 : 0) - (foe ? 25 : 0);
    if (Math.abs(v) >= 12) set(c, o, Math.round(v), v > 0 ? pickOne(LIKED) : foe ? 'Their Houses do not forgive each other' : pickOne(DISLIKED));
  }
}
// at the start of a campaign, and for one saved before there were bonds
export function setup() {
  C().bonds = {}; const find = n => C().cmdrs.find(c => c.name.startsWith(n + ' '));
  for (const [x, y, v, why] of LORE) { const a = find(x), b = find(y); if (a && b) set(a, b, v, why); }
  for (const c of C().cmdrs) if (c.lore || c.courtier) c.met = true;
  for (const c of C().cmdrs) if (!c.met) meet(c);
}

// ---------------------------------------------------------------- what bonds do on the campaign map
const cmdrsOf = fls => fls.map(f => ({ f, c: CM.cmdrOf(f), s: K.fleetStr(f) })).filter(x => x.c && x.f.ships.length);
// the pairs among these fleets, each with what it is worth. A pair counts in full when the smaller of the two fleets
// is a fifth of the whole or more: a lone corvette under a friend does not lift an armada
export function pairsIn(fls) {
  const L = cmdrsOf(fls), tot = fls.reduce((a, f) => a + K.fleetStr(f), 0) || 1, out = [];
  if (L.length < 2) return out;
  for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
    const a = L[i], b = L[j]; if (!both(a.c, b.c)) continue; const v = bondOf(a.c, b.c), l = level(v); if (!l) continue;
    out.push({ a: a.c, b: b.c, v, l, m: LEVEL[l].mul * Math.min(1, Math.min(a.s, b.s) / tot / .2) });
  }
  return out;
}
export const vengeful = (c, foes) => !!(c && c.venge && c.venge.t >= C().turn && foes.includes(c.venge.f));
const vengeIn = (fls, foes) => { const tot = fls.reduce((a, f) => a + K.fleetStr(f), 0) || 1; return cmdrsOf(fls).filter(x => vengeful(x.c, foes)).map(x => ({ c: x.c, m: VENGE_MUL * x.s / tot })); };
// the strength these fleets gain or lose by who leads them, against these foes: from 0.9 to 1.16
export const sideMul = (fls, foes) => 1 + clamp(pairsIn(fls).reduce((a, p) => a + p.m, 0), -MAX_MUL, MAX_MUL) + vengeIn(fls, foes).reduce((a, x) => a + x.m, 0);
const pct = m => `${m >= 0 ? '+' : '−'}${Math.max(1, Math.round(Math.abs(m) * 100))}%`;
// the same in words, for the battle screen: [text, good?]
export function sideLines(fls, foes) {
  const out = pairsIn(fls).sort((x, y) => Math.abs(y.m) - Math.abs(x.m)).map(p => [`${short(p.a)} and ${short(p.b)} ${p.v > 0 ? (p.l === 'sworn' ? 'fight as one' : 'trust each other’s flanks') : (p.l === 'feud' ? 'will not cover each other' : 'get in each other’s way')}: ${pct(p.m)} strength`, p.v > 0]);
  for (const x of vengeIn(fls, foes)) out.push([`${short(x.c)} means to avenge ${x.c.venge.who}: ${pct(x.m)} strength`, true]);
  return out;
}
const near = (c, o) => { const f = C().fleets.find(x => x.id === c.fleet), g = C().fleets.find(x => x.id === o.fleet); return !!(f && g && f.at && f.at === g.at && !f.transit && !g.transit); };
// what the people around an officer add to their loyalty: a part each for company, chains and the throne
export function loyParts(c) {
  const out = [], L = bondsOf(c); if (!L.length) return out;
  if (c.state === 'fleet') {
    const by = L.filter(x => x.c.state === 'fleet' && near(c, x.c)), up = by.find(x => x.v > 0), dn = by.find(x => x.v < 0);
    if (up) out.push([`Serves beside ${short(up.c)}`, LEVEL[up.l].loy]); if (dn) out.push([`Shares an orbit with ${short(dn.c)}`, LEVEL[dn.l].loy]);
  }
  const ch = L.find(x => x.v >= FRIEND && x.c.state === 'captured'); if (ch) out.push([`${short(ch.c)} left in chains`, -Math.min(10, 2 + (ch.c.chainW || 0) * .5)]);
  const rl = RU.actingOf(c.owner); if (rl && !rl.council && rl !== c) { const x = L.find(o => o.c === rl); if (x) out.push([x.v > 0 ? `${short(rl)}’s friend` : `No friend of ${short(rl)}’s`, clamp(x.v * .1, -10, 10)]); }
  return out;
}
// how an officer would sit with the commanders already where a fleet is: the AI weighs it, the appointment list shows it
const company = (c, fl) => (fl.at && !fl.transit ? K.fleetsAt(fl.at, fl.owner) : []).filter(f => f !== fl).map(f => CM.cmdrOf(f)).filter(o => o && o !== c);
export const fit = (c, fl) => clamp(company(c, fl).reduce((a, o) => a + bondOf(c, o), 0) / 100, -1, 1) * .8;
export function appointLines(c, fl) {
  const out = []; for (const o of company(c, fl)) { const l = level(bondOf(c, o)); if (l) out.push([`${LEVEL[l].name} with ${short(o)}, who is here`, bondOf(c, o) > 0]); }
  const old = CM.cmdrOf(fl); if (old && old !== c) out.push([`${short(old)} will resent being replaced`, false]);
  const over = CM.pool(fl.owner).filter(o => o !== c && o.rank > c.rank && !RU.isRoyal(o)); if (over.length) out.push([`${over.slice(0, 2).map(short).join(' and ')}${over.length > 2 ? ` and ${over.length - 2} more` : ''} outrank${over.length > 1 ? '' : 's'} them, and will mind`, false]);
  return out;
}
// command.js assign: the one who lost the fleet, and the seniors left ashore, know who has it now
export function onAssign(c, old, passed) {
  if (old) add(old, c, -14, `${short(c)} took ${short(old)}’s fleet`);
  for (const o of passed) add(o, c, -6, `${short(c)} was given a fleet over ${short(o)}’s head`);
}
// command.js defect: friends are shaken, and those who never trusted the traitor say so. Called before the change of side
export function onDefect(c) {
  for (const { c: o, v } of bondsOf(c)) CM.grieve(o, v > 0 ? `${short(c)} betrayed us` : `Always said ${short(c)} was false`, v >= SWORN ? -12 : v > 0 ? -7 : 5);
}

// ---------------------------------------------------------------- after a battle (camp.js, once the fates are settled)
const fought = (f, res) => { const k = (res.space ? res.space.near : res.world) + '|' + C().turn; return (res.space && f.batE === res.space.id) || (f.at === res.world && !f.transit && !res.space) || (f.transit && f.transit.bat === k) || f.bat === k; };
export function afterBattle(res) {
  res.bonds = []; if (res.withdrew || res.terms || res.surrendered) return;
  const nm = bodyOf(res.space ? res.space.near : res.world).name, me = C().player;
  for (const o of new Set([...(res.wins || []), ...(res.loses || [])])) {
    if (o === 'neu') continue; const won = (res.wins || []).includes(o), L = C().fleets.filter(f => f.owner === o && fought(f, res)).map(f => CM.cmdrOf(f)).filter(Boolean);
    for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
      const [a, b] = L[i].rank >= L[j].rank ? [L[i], L[j]] : [L[j], L[i]], v = bondOf(a, b); let r;
      if (won) r = v < FRIEND && a.rank === b.rank && rnd() < .2 ? add(a, b, -10, `Quarrelled over who won ${nm}`) : add(a, b, { pyrrhic: 5, decisive: 12, annihilation: 14 }[res.grade] || 8, `Won together at ${nm}`);
      else r = v >= FRIEND || (v > RIVAL && rnd() < .4) ? add(a, b, 5, `Got each other out of ${nm}`) : add(a, b, -9, `${short(b)} blames ${short(a)} for ${nm}`);
      if (r && o === me) res.bonds.push(r);
    }
    // a shared victory: whose was it?
    if (won && o === me && L.length > 1 && rnd() < .3 && !(C().creditT > C().turn - 8)) {
      const [a, b] = L.slice().sort((x, y) => y.rank - x.rank || rnd() - .5); C().creditT = C().turn; ST.queueEvent('credit', o, { a: a.id, b: b.id, nm });
    }
  }
}
// one of them killed or taken: friends grieve, and remember who did it
function fate(k, c, by) {
  if (!C().bonds || !c || (k !== 'kill' && k !== 'capture')) return;
  for (const o of C().cmdrs) {
    if (o === c || o.owner !== c.owner || !alive(o)) continue; const v = bondOf(o, c); if (v < FRIEND) continue;
    if (k === 'kill') CM.grieve(o, `Mourns ${short(c)}`, v >= SWORN ? -8 : -4);
    if (by && by !== 'neu' && by !== c.owner && v >= 40) { o.venge = { f: by, t: C().turn + VENGE_T, who: short(c) }; if (o.owner === C().player && o.state === 'fleet') K.note(`${o.name} swears to make ${K.BLOC_NAME[by].replace('The ', 'the ')} pay for ${c.name}.`, 'gold'); }
  }
}
// one commander saved by another, for whoever brings officers home
export const rescued = (saver, c, nm) => add(saver, c, 30, `${short(saver)} brought ${short(c)} home${nm ? ' from ' + nm : ''}`);
// the week: new officers meet the corps, and feelings settle slowly back to what lies under them
export function tick() {
  if (!C().bonds) setup();
  for (const c of C().cmdrs) { if (!c.met && c.state !== 'dead') meet(c); if (c.venge && c.venge.t < C().turn) c.venge = null; }
  const live = new Map(C().cmdrs.filter(alive).map(c => [String(c.id), c]));
  for (const k in C().bonds) { const [x, y] = k.split('|'), r = C().bonds[k]; if (!live.has(x) || !live.has(y)) { delete C().bonds[k]; continue; } r.v += (r.base - r.v) * .01; }
}

// ---------------------------------------------------------------- the cards
const fit4 = c => c && (c.state === 'fleet' || c.state === 'pool') && !c.wounded;
const gold = c => /Gold/.test(c.colour || '');
const pair = t => [byId(t.a), byId(t.b)];
const ok2 = t => { const [a, b] = pair(t); return both(a, b); };
const CARDS = {
  feud: { title: 'Two captains, one quarrel', kind: 'war', cd: 10, ai: 2,
    when: f => { const L = pairsOf(f).filter(p => p.v <= -40 && fit4(p.a) && fit4(p.b) && !RU.isRoyal(p.a) && !RU.isRoyal(p.b)); if (!L.length) return null; const p = pickOne(L); return { a: p.a.id, b: p.b.id }; },
    text: (f, t) => { const [a, b] = pair(t), r = recOf(a, b), why = r && r.log[0]; return `${a.name} and ${b.name} have come to blows in front of their officers.${why ? ` What lies under it: ${why.w.charAt(0).toLowerCase() + why.w.slice(1)}.` : ''} The crews are taking sides. Each of them has written to you about the other.`; },
    choices: [
      { label: 'Back the first', tip: 'The first named: loyalty +8 · the other: loyalty −10 · the feud deepens', fx: (f, t) => back(t, 0) },
      { label: 'Back the second', tip: 'The second named: loyalty +8 · the other: loyalty −10 · the feud deepens', fx: (f, t) => back(t, 1) },
      { cost: { inf: 30 }, label: 'Make them swear peace before you', tip: '−30 influence · their bond +35', fx: (f, t) => { K.C.fac[f].res.inf -= 30; if (ok2(t)) add(...pair(t), 35, 'Swore peace before the throne'); } },
      { label: 'Let them settle it with razors', tip: 'The loser is wounded, and one time in ten dies · if both live, honour is satisfied: their bond +45', fx: (f, t) => {
        if (!ok2(t)) return; let [a, b] = pair(t); const sk = c => (CM.hasT(c, 'peerless') ? 3 : 1) + c.rank * .3 + (gold(c) ? .7 : 0); if (rnd() > sk(a) / (sk(a) + sk(b))) [a, b] = [b, a];
        const fl = C().fleets.find(x => x.id === b.fleet) || null;
        if (rnd() < .1) { CM.kill(b, fl, `${b.name} is killed by ${a.name} in a duel between officers.`); CM.grieve(a, 'Killed a brother officer', -5); }
        else { CM.wound(b, fl, 'a duel between officers'); add(a, b, 45, 'Settled it with razors'); } } } ] },
  credit: { title: 'Whose victory?', kind: 'war', cd: 8, ai: 2, when: () => null,
    text: (f, t) => { const [a, b] = pair(t); return `The holos want one face for ${t.nm}. ${a.name} commanded the line. ${b.name} says the battle turned on what their own ships did, and has the logs to show it. Whoever you name will be toasted on every world we hold.`; },
    choices: [
      { label: 'Name the first', tip: 'The first named: +40 experience and loyalty +6 · the other: loyalty −4 and their bond −15', fx: (f, t) => credit(t, 0) },
      { label: 'Name the second', tip: 'The second named: +40 experience and loyalty +6 · the other: loyalty −4 and their bond −15', fx: (f, t) => credit(t, 1) },
      { label: 'They won it together', tip: 'Their bond +8 · neither is quite content: loyalty −1 each', fx: (f, t) => { if (!ok2(t)) return; const [a, b] = pair(t); add(a, b, 8, `Shared the honours of ${t.nm}`); CM.grieve(a, 'Had to share the honours', -1); CM.grieve(b, 'Had to share the honours', -1); } } ] },
  bringhome: { title: 'Bring them home', kind: 'fall', cd: 14, ai: 1,
    when: f => { for (const c of C().cmdrs) { if (c.owner !== f || c.state !== 'captured' || !c.captor || c.captor === 'neu' || RU.isRoyal(c)) continue; const x = bondsOf(c).find(o => o.v >= 40 && fit4(o.c)); if (x) return { a: x.c.id, b: c.id }; } return null; },
    text: (f, t) => { const [a, b] = pair(t), R = P.ransomOf(b); return `${a.name} comes to you without being sent for. ${b.name} is in a cell on the word of ${K.BLOC_NAME[b.captor] || 'the enemy'}, and ${a.name} has not slept well since. The price is known: ${R.he.toLocaleString()} He-3 and ${R.inf} influence, if they will take it.`; },
    choices: [
      { label: 'Offer the ransom', tip: 'We pay the prisoner’s ransom, if we have it and their captors agree · the friend’s loyalty +10 for the asking', fx: (f, t) => { const [a, b] = pair(t); if (a) CM.grieve(a, `You tried to bring ${b ? short(b) : 'them'} home`, 10); if (b && b.state === 'captured') { const e = P.ransomBack(f, b.id); if (e && e !== 'refused' && f === C().player) K.note(`We cannot meet the price of ${b.name}: ${e}.`, 'bad'); } } },
      { label: 'The war comes first', tip: 'The friend’s loyalty −8', fx: (f, t) => { const [a, b] = pair(t); if (a) CM.grieve(a, `You left ${b ? short(b) : 'them'} there`, -8); } } ] },
};
function back(t, i) { if (!ok2(t)) return; const p = pair(t), a = p[i], b = p[1 - i]; CM.grieve(a, 'You took their side', 8); CM.grieve(b, `You took ${short(a)}’s side`, -10); add(a, b, -15, 'The throne was made to choose between them', true); }
function credit(t, i) { if (!ok2(t)) return; const p = pair(t), a = p[i], b = p[1 - i]; CM.gainXp(a, 40); CM.grieve(a, `Named for ${t.nm}`, 6); CM.grieve(b, `Robbed of ${t.nm}`, -4); add(a, b, -15, `${short(a)} took the credit for ${t.nm}`); }
// a card's choice with the officers' own names on it, for the event screen
export function label(ev, i, c) {
  if (!CARDS[ev.k] || !ev.t || ev.t.a == null) return c; const [a, b] = pair(ev.t); if (!a || !b) return c;
  const sub = s => s.replace(/the first named/gi, short(a)).replace(/the second named/gi, short(b)).replace(/the first/gi, a.name).replace(/the second/gi, b.name).replace(/the other/gi, i === 1 ? short(a) : short(b)).replace(/the friend/gi, short(a));
  return { ...c, label: sub(c.label), tip: sub(c.tip) };
}
// the two officers a card is about
export const facesOf = ev => CARDS[ev.k] && ev.t ? pair(ev.t).filter(Boolean) : [];
// a card that waited while one of its officers died or changed sides is dropped
export const stale = ev => !!CARDS[ev.k] && !(ev.t && ok2(ev.t) && (ev.k !== 'bringhome' || byId(ev.t.b).state === 'captured'));

// ---------------------------------------------------------------- in a battle fought on the map
// base morale each side brings (battle.js, after morale.js setup): a point for each per cent, with the reasons
export function toField(M, sides) {
  sides.forEach(({ fls, foes }, t) => { if (!fls.length) return; const v = Math.round((sideMul(fls, foes) - 1) * 100); if (!v) return; M.base[t] += v;
    const L = sideLines(fls, foes)[0]; M.ev.unshift({ t: 0, team: t, v: -v, why: L ? L[0].split(':')[0] : 'Who leads them' }); });
}
let W = null;
const up = t => t.state === 'aboard' && t.ship && !t.ship.dead && !t.ship.offField && !t.ship.surrendered && !t.ship.derelict;
const following = t => S.ships.filter(s => !s.dead && !s.offField && s.team === t.team && !s.def.static && !s.def.fighter && !s.def.shell && (s === t.ship || (t.recs ? t.recs.includes(s.campRef) : s.group && s.group.flag === t.ship)));
export function fieldStart(tac) {
  W = { next: 0, L: [] }; if (!C().bonds) return;
  for (const t of tac) { const f = C().fleets.find(x => x.id === t.camp.fleet); t.recs = f ? f.ships.slice() : null; }
  for (const a of tac) for (const b of tac) { if (a === b || a.team !== b.team || !both(a.camp, b.camp)) continue; const v = bondOf(a.camp, b.camp); if (v >= FRIEND) W.L.push({ a, b, v, help: false, grief: false }); }
}
// once a second. a: the friend who acts; b: the one in trouble
export function fieldTick() {
  if (!W || S.time < W.next) return; W.next = S.time + 1;
  for (const x of W.L) {
    const { a, b, v } = x; if (!up(a)) continue; const ours = a.team === 0, note = (t, c) => S.hooks && S.hooks.note && S.hooks.note((ours ? '' : 'Enemy: ') + t, c);
    if (!x.grief && (b.state === 'dead' || (b.ship && b.ship.dead))) {
      x.grief = true; const T = v >= SWORN ? 40 : 25;
      for (const s of following(a)) { if (!(s.gunT > S.time && s.gunK > 1.2)) { s.gunT = S.time + T; s.gunK = 1.2; } s.loyT = Math.max(s.loyT || 0, S.time + T); }
      note(`${a.name} saw ${short(b.camp)}’s flagship go: ${short(a.camp)}’s ships fire 20% harder and will not break for ${T} seconds`, ours ? 0xffd27a : 0xff8a7a); if (ours) CO.say('bondGrief', a.ship, { T: short(b.camp) });
    } else if (!x.help && up(b) && b.ship.hp < b.ship.def.hp * .5) {
      x.help = true; for (const s of following(a)) s.helmT = Math.max(s.helmT || 0, S.time + 20);
      note(`${b.name} is in trouble, and ${short(a.camp)}’s ships find more speed for 20 seconds`, ours ? 0x9be8a8 : 0xff8a7a); if (ours) CO.say('bondHelp', a.ship, { T: short(b.camp) });
    }
  }
}
export function fieldEnd() { W = null; }

// registered once every module has loaded: these import each other
queueMicrotask(() => { if (!CM.FATE.includes(fate)) CM.FATE.push(fate); Object.assign(ST.EVENTS, CARDS); });
if (typeof window !== 'undefined') window.__BD = { add, bondOf, pairsOf, sideMul, W: () => W };
