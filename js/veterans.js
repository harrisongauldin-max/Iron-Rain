// Veteran crews that outlive their ships. A crew that got away in pods and was picked up by its own side waits
// ashore, and takes over the next hull its navy puts into service: her rank, her name and her honours go with it.
// One taken by the enemy shares the fate of the crews that struck their colours (conquest.js).
import { C, note } from './camp.js';

export const RANKS = ['', 'Blooded', 'Veteran', 'Scarred'];
const MAX = 12; // a navy keeps the best dozen together; the rest go back to the depots as ordinary hands
// a crew worth saving by name: one that has earned a rank, or taken a name, or come through three battles
export const isVet = r => !!r && ((r.rank || 0) >= 1 || !!r.crewName || (r.battles || 0) >= 3);
export const crewOf = (r, name, n) => ({ ship: r.name || name, crewName: r.crewName || null, rank: Math.max(1, r.rank || 0), honours: r.honours || 0, n: Math.round(n || 0) });
export const nameOf = v => v.crewName || `the crew of the ${v.ship}`;
export const cap = t => t.charAt(0).toUpperCase() + t.slice(1);
export const waiting = f => (C.crews && C.crews[f]) || [];

export function home(f, v) {
  if (!f || f === 'neu') return; C.crews = C.crews || {}; const L = C.crews[f] = C.crews[f] || [];
  L.push(v); L.sort((a, b) => b.rank - a.rank || b.honours - a.honours); L.length = Math.min(L.length, MAX);
}
// a hull goes into service: the best crew waiting takes her. Returns that crew, or null
export function berth(f, s, name) {
  const L = waiting(f), i = L.findIndex(v => v.rank > (s.rank || 0)); if (i < 0) return null;
  const [v] = L.splice(i, 1); s.rank = v.rank; if (v.crewName) s.crewName = v.crewName; s.honours = Math.max(s.honours || 0, v.honours);
  if (f === C.player) note(`${cap(nameOf(v))}, saved when the ${v.ship} was lost, take over the new ${name}: she sails with a ${RANKS[v.rank]} crew.`, 'good');
  return v;
}
// a hull lost with nobody watching (a battle left to the dice): about half her crew's chances are good
export function lost(f, s, name, n, held, out, rnd = Math.random) {
  if (!isVet(s) || rnd() > .55) return null; const v = crewOf(s, name, n);
  if (held) { home(f, v); if (f === C.player) note(`${cap(nameOf(v))} were picked up in their pods after the battle, and wait for a new ship.`, 'good'); }
  else if (out) out.push(v);
  return v;
}
