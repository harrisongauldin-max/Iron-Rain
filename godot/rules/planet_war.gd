# Iron Rain: the war for a planet. A port of js/planetwar.js (GD1, the Godot trial; claude/godot-trial.md).
# Function by function, with the JavaScript's names, so that the same inputs and the same dice give the same war
# (tests: godot/tests/parity.gd against tests/godot_parity_dump.mjs). Pure: no scene, no nodes.
#
# How the JavaScript is matched exactly:
#  - Every number is a 64-bit float, as in JavaScript (no GDScript int division by accident). Integers held in floats are
#    exact below 2^53, so troop counts and ids behave alike.
#  - The 32-bit LCGs run in 64-bit ints with `& 0xFFFFFFFF` for JavaScript's `>>> 0`.
#  - Math.round is floor-with-ties-up (_jround), not GDScript's round() (ties away from zero).
#  - Array.prototype.sort is V8's TimSort; every array sorted here is under 64 long, where TimSort is one run plus a
#    binary insertion sort, reproduced in _sort (so even comparators that tie or return NaN order things as V8 does).
#  - undefined is an absent key; null is a null value (JSON.stringify keeps the second and drops the first).
#  - Objects compared by identity in the JavaScript (Sets of armies, `a !== big`) are compared by army id or is_same.
#  - Number.toLocaleString() for the log is en-US grouping (_loc).
#  - Math.exp, Math.log and ** go through jsmath.gd (V8's fdlibm), not GDScript's exp/log/pow (the C library).
#  - Math.random, where the JavaScript falls back to it, is math_random (a seeded stand-in in the tests).
extends RefCounted

const JM = preload("res://rules/jsmath.gd") # Math.exp, Math.log and ** exactly as V8 computes them

const D := PI / 180.0

static func vec(lat: float, lon: float) -> Array:
	return [cos(lat * D) * cos(lon * D), cos(lat * D) * sin(lon * D), sin(lat * D)]

static func _clamp(v: float, a: float, b: float) -> float:
	return a if v < a else (b if v > b else v)

# ---------------------------------------------------------------- JavaScript semantics
static func _t(v) -> bool: # truthiness
	if v == null: return false
	match typeof(v):
		TYPE_BOOL: return v
		TYPE_INT: return v != 0
		TYPE_FLOAT: return v != 0.0 and not is_nan(v)
		TYPE_STRING, TYPE_STRING_NAME: return v != ""
	return true

static func _or(v, d): # v || d
	return v if _t(v) else d

static func _nn(v, d): # v ?? d
	return d if v == null else v

static func _jround(x: float) -> float: # Math.round
	var f := floorf(x)
	return f + 1.0 if x - f >= 0.5 else f

static func _num(v) -> float: # what V8's sort makes of a comparator's result
	if typeof(v) == TYPE_BOOL: return 1.0 if v else 0.0
	var f := float(v)
	return 0.0 if is_nan(f) else f

static func _b(v: bool) -> float: # a boolean in arithmetic
	return 1.0 if v else 0.0

static func _dg(d: Dictionary, k) -> float: # d[k] in arithmetic and comparisons; undefined is NaN
	var v = d.get(k)
	return NAN if v == null else float(v)

# V8's Array.prototype.sort for arrays shorter than 64 (TimSort: the first run, reversed if descending, then a binary
# insertion sort of the rest). In place; returns arr.
static func _sort(arr: Array, cmp: Callable) -> Array:
	var n := arr.size()
	if n < 2: return arr
	assert(n < 64, "planet_war.gd _sort: only V8's short-array path is reproduced")
	var run := 2
	var order := _num(cmp.call(arr[1], arr[0]))
	var desc := order < 0.0
	var prev = arr[1]
	for idx in range(2, n):
		var cur = arr[idx]
		order = _num(cmp.call(cur, prev))
		if desc:
			if order >= 0.0: break
		elif order < 0.0: break
		prev = cur
		run += 1
	if desc:
		var lo := 0
		var hi := run - 1
		while lo < hi:
			var tmp = arr[lo]; arr[lo] = arr[hi]; arr[hi] = tmp
			lo += 1; hi -= 1
	for start in range(run, n):
		var left := 0
		var right := start
		var pivot = arr[start]
		while left < right:
			var mid := left + ((right - left) >> 1)
			if _num(cmp.call(pivot, arr[mid])) < 0.0: right = mid
			else: left = mid + 1
		var p := start
		while p > left:
			arr[p] = arr[p - 1]
			p -= 1
		arr[left] = pivot
	return arr

static func _first(arr: Array):
	return null if arr.is_empty() else arr[0]

# Number.prototype.toLocaleString() for the log (en-US; whole numbers, which is all the log prints)
static func _loc(x: float) -> String:
	var neg := x < 0.0
	var s := str(int(absf(x)))
	var out := ""
	var c := 0
	for i in range(s.length() - 1, -1, -1):
		out = s[i] + out
		c += 1
		if c % 3 == 0 and i > 0: out = "," + out
	return ("-" if neg else "") + out

static func _ns(x) -> String: # a number in a template string
	var f := float(x)
	if f == floor(f) and absf(f) < 1e21: return str(int(f))
	return str(f)

static func _includes(arr: Array, v) -> bool:
	for x in arr:
		if x == v: return true
	return false

# Math.random: the JavaScript falls back to it in a few places (a battle left unresolved at weekEnd, a fought battle's
# generators). The tests replace it with a seeded generator on both sides.
static var math_random: Callable = func() -> float: return randf()

# The JavaScript's seeded generator: s = (s * 1664525 + 1013904223) >>> 0; s / 2^32
class Lcg:
	var s: int = 0
	func _init(seed: int) -> void:
		s = seed & 0xFFFFFFFF
	func next() -> float:
		s = (s * 1664525 + 1013904223) & 0xFFFFFFFF
		return float(s) / 4294967296.0

static func lcg(seed: int) -> Callable:
	var g := Lcg.new(seed) # the lambda holds the generator (a bound Callable alone would not keep it alive)
	return func() -> float: return g.next()

# ---------------------------------------------------------------- the maps
static var MAPS := {
	"mercury": {
		"name": "Mercury", "capital": "tyche",
		"provs": [
			{ "id": "tyche", "name": "Tyche", "lat": 46.0, "lon": -26.0, "kind": "capital", "terrain": "alpine", "pop": 0.26, "gar": 0.34, "walls": 1.0, "guns": 0.3, "note": "the capital" },
			{ "id": "heliopolis", "name": "Heliopolis", "lat": -4.0, "lon": -24.0, "kind": "city", "terrain": "temperate", "pop": 0.26, "gar": 0.25, "walls": 2.0, "guns": 0.4, "port": 1.0, "field": "mercury", "note": "the centre of commerce; spaceport" },
			{ "id": "keryx", "name": "Keryx", "lat": 8.0, "lon": 40.0, "kind": "port", "terrain": "temperate", "pop": 0.14, "gar": 0.11, "port": 1.0, "note": "port city" },
			{ "id": "ladon", "name": "Waste of Ladon", "lat": 6.0, "lon": 2.0, "kind": "towns", "terrain": "desert", "pop": 0.08, "gar": 0.06, "note": "mining towns" },
			{ "id": "highlands", "name": "Northern highlands", "lat": 38.0, "lon": 8.0, "kind": "forts", "terrain": "highland", "pop": 0.06, "gar": 0.16, "guns": 0.3, "note": "hill forts guarding the road to Tyche, with half the capital's batteries" },
			{ "id": "jungles", "name": "Southern jungles", "lat": -30.0, "lon": 5.0, "kind": "towns", "terrain": "jungle", "pop": 0.08, "gar": 0.04, "note": "scattered towns" },
			{ "id": "borw", "name": "Borealis West", "lat": 22.0, "lon": 162.0, "kind": "port", "terrain": "temperate", "pop": 0.07, "gar": 0.03, "port": 1.0, "note": "far side" },
			{ "id": "bore", "name": "Borealis East", "lat": -4.0, "lon": 204.0, "kind": "towns", "terrain": "jungle", "pop": 0.05, "gar": 0.01, "note": "far side" },
		],
		"roads": [["tyche", "heliopolis"], ["tyche", "highlands"], ["highlands", "keryx"], ["highlands", "ladon"], ["heliopolis", "ladon"], ["heliopolis", "jungles"],
			["ladon", "keryx"], ["ladon", "jungles"], ["keryx", "jungles"], ["borw", "bore"]],
		"loop": [["tyche", "heliopolis"], ["heliopolis", "keryx"]],
		"sea": [["keryx", "borw"], ["heliopolis", "borw"], ["keryx", "bore"]],
	},
}
static var _pidx := {} # world -> { prov id -> prov } (a lookup cache; the JavaScript's find gives the same answers)

static func hasMap(world) -> bool:
	return MAPS.has(world)
static func M(war: Dictionary) -> Dictionary:
	return MAPS[war["world"]]
static func P(war: Dictionary, id) -> Dictionary:
	var w = war["world"]
	if not _pidx.has(w):
		var idx := {}
		for p in MAPS[w]["provs"]: idx[p["id"]] = p
		_pidx[w] = idx
	return _pidx[w].get(id)
static func neighbours(world, id) -> Array:
	var m: Dictionary = MAPS[world]
	var out := []
	for pair in m["roads"] + m["sea"]:
		if pair[0] == id and not out.has(pair[1]): out.append(pair[1])
		if pair[1] == id and not out.has(pair[0]): out.append(pair[0])
	return out
static func byLoop(world, a, b) -> bool:
	for xy in MAPS[world]["loop"]:
		if (xy[0] == a and xy[1] == b) or (xy[0] == b and xy[1] == a): return true
	return false
static func bySea(world, a, b) -> bool:
	for xy in MAPS[world]["sea"]:
		if (xy[0] == a and xy[1] == b) or (xy[0] == b and xy[1] == a): return true
	return false
# where an army can get to in one week: a road neighbour, or two steps along the gravLoop while both ends are ours
static func reach(war: Dictionary, army: Dictionary) -> Array:
	var w = war["world"]
	var out := neighbours(w, army["prov"])
	for n in neighbours(w, army["prov"]):
		if byLoop(w, army["prov"], n) and war["provs"][n]["own"] == army["side"]:
			for n2 in neighbours(w, n):
				if byLoop(w, n, n2) and n2 != army["prov"] and not out.has(n2): out.append(n2)
	return out

# ---------------------------------------------------------------- strength and battles
static var TUNE := { "def": 3.45 }
static var HOLD := { "city:temperate": 0.92, "port:temperate": 0.92, "towns:desert": 1.4, "towns:jungle": 1.62, "forts:highland": 1.62, "capital:alpine": 0.87 }
static var HOLD_KIND := { "capital": 0.9, "city": 0.92, "port": 0.92, "towns": 1.5, "forts": 1.62 }
const WALL := 1.52
const LEGION := 1.54
const LANDING := 1.34
static func holdOf(p: Dictionary) -> float:
	return _nn(HOLD.get(p["kind"] + ":" + p["terrain"]), _nn(HOLD_KIND.get(p["kind"]), 1.2))
static func wallsK(war: Dictionary, p: Dictionary) -> float:
	var pr: Dictionary = war["provs"][p["id"]]
	return JM.jpow(WALL, pr["walls"] * (1.0 - _or(pr.get("breach"), 0.0))) if _t(pr["walls"]) else 1.0
static func native(war: Dictionary, prov, side) -> float:
	var p := P(war, prov)
	return (holdOf(p) * wallsK(war, p) if war["provs"][prov]["own"] == side else 1.0) * (LEGION if side == "att" else 1.0)
static func qual(war: Dictionary, side, prov, ck = null) -> float:
	return (war["attQ"] if side == "att" else war["defQ"]) * maxf(_or(ck, 1.0), stackK(war, side, prov)) * support(war, side, prov)
static func power(war: Dictionary, side, prov, men: float, ck = null) -> float:
	return men * native(war, prov, side) * qual(war, side, prov, ck)

# ---------------------------------------------------------------- commanders
static var CMDR_T := {
	"inspiring": "+4% strength", "quarter": "no losses out of supply", "shield": "holding its province, the army loses a quarter less",
	"hunter": "an enemy it beats loses a tenth more", "discipline": "beaten, the army loses a fifth less", "rain": "its landing loses 30% less in the sky",
	"butcher": "a siege it leads opens the walls faster", "breacher": "a siege it leads opens the walls faster", "beloved": "a captured city where it stands raises twice the levy",
}
static func leadOf(a):
	if not (_t(a) and _t(a.get("cmdrs")) and a["cmdrs"].size() > 0): return null
	var b = a["cmdrs"][0]
	for i in range(1, a["cmdrs"].size()):
		var c = a["cmdrs"][i]
		if float(_or(c.get("ar"), 1.0)) > float(_or(b.get("ar"), 1.0)): b = c
	return b
static func hasT(a, t) -> bool:
	var c = leadOf(a)
	return _t(c) and _t(c.get("t")) and _includes(c["t"], t)
static func stackHas(war: Dictionary, side, prov, t) -> bool:
	for a in war["armies"]:
		if a["side"] == side and a["prov"] == prov and a["men"] > 0.0 and hasT(a, t): return true
	return false
static func cmdrK(c) -> float:
	if not _t(c): return 1.0
	return float(_or(c.get("ar"), 1.0)) * (1.04 if _t(c.get("t")) and _includes(c["t"], "inspiring") else 1.0)
static func stackK(war: Dictionary, side, prov) -> float:
	var k := 1.0
	for a in war["armies"]:
		k = maxf(k, cmdrK(leadOf(a))) if a["side"] == side and a["prov"] == prov and a["men"] > 0.0 else k
	return k
static func assign(war: Dictionary, cmdrId, armyId) -> bool:
	var to = null
	for a in war["armies"]:
		if a["id"] == armyId: to = a; break
	if to == null: return false
	var from = null
	for a in war["armies"]:
		var has := false
		for c in _or(a.get("cmdrs"), []):
			if c["id"] == cmdrId: has = true; break
		if has: from = a; break
	if from == null or is_same(from, to) or from["prov"] != to["prov"] or from["side"] != to["side"]: return false
	var c = null
	for x in from["cmdrs"]:
		if x["id"] == cmdrId: c = x; break
	from["cmdrs"] = from["cmdrs"].filter(func(x): return not is_same(x, c))
	if not _t(to.get("cmdrs")): to["cmdrs"] = []
	to["cmdrs"].append(c)
	return true
static func cmdrsOf(war: Dictionary, side) -> Array:
	var out := []
	for a in war["armies"]:
		if a["side"] != side: continue
		for c in _or(a.get("cmdrs"), []):
			var o: Dictionary = c.duplicate()
			o["army"] = a["id"]; o["prov"] = a["prov"]
			out.append(o)
	return out

# ---------------------------------------------------------------- auto-resolve
static var FIT := { "s": 0.24, "lossW": 0.2, "lossL": 0.46 }
static func oddsOf(pa: float, pd: float) -> float:
	var r := JM.jlog(maxf(1e-6, pa) / maxf(1e-6, pd))
	return 1.0 / (1.0 + JM.jexp(-r / FIT["s"]))
static func landingAt(war: Dictionary, prov) -> bool:
	for b in _or(war.get("pending"), []):
		if b["prov"] == prov and b["kind"] == "landing": return true
	return false
static func oddsAt(war: Dictionary, prov) -> float:
	return oddsOf(power(war, "att", prov, sideMen(war, "att", prov)) / (LANDING if landingAt(war, prov) else 1.0), power(war, "def", prov, sideMen(war, "def", prov)))
static func fight(war: Dictionary, prov, rnd: Callable):
	var ma := sideMen(war, "att", prov)
	var md := sideMen(war, "def", prov)
	if not _t(ma) or not _t(md): return null
	var pa := power(war, "att", prov, ma) / (LANDING if landingAt(war, prov) else 1.0)
	var pd := power(war, "def", prov, md)
	var p := oddsOf(pa, pd)
	var won := "att" if rnd.call() < p else "def"
	var pw := pa if won == "att" else pd
	var pl := pd if won == "att" else pa
	var lw := _clamp(FIT["lossW"] * pl / pw * (0.8 + rnd.call() * 0.4), 0.03, 0.6)
	var ll := _clamp(FIT["lossL"] * (0.8 + rnd.call() * 0.4) + 0.1 * pl / pw, 0.3, 0.95)
	var pr: Dictionary = war["provs"][prov]
	var taker := other(pr["own"])
	var genHit: bool = coverOf(war, pr["own"], prov) == "city" and rnd.call() < SHIELD["genFall"] * (p if taker == "att" else 1.0 - p)
	return outcome(war, prov, won, lw if won == "att" else ll, lw if won == "def" else ll, p, "auto", genHit, rnd)

static func outcome(war: Dictionary, prov, won: String, lostA: float, lostD: float, p: float, how: String, genHit := false, rnd = null):
	if rnd == null: rnd = math_random
	var ma := sideMen(war, "att", prov)
	var md := sideMen(war, "def", prov)
	var lose := "def" if won == "att" else "att"
	var holder: String = war["provs"][prov]["own"]
	var pr0: Dictionary = war["provs"][prov]
	if genHit and won == holder and _t(pr0["sh"]) and not _t(pr0["sh"]["down"]):
		pr0["sh"]["down"] = true
		war["log"].append("%s's shield generator is wrecked in the fighting: the shield is down for good." % P(war, prov)["name"])
	var loss := func(side: String) -> float:
		var f: float = lostA if side == "att" else lostD
		if side == holder and stackHas(war, side, prov, "shield"): f *= 0.75
		if side == lose and stackHas(war, side, prov, "discipline"): f *= 0.8
		if side == lose and stackHas(war, won, prov, "hunter"): f += 0.1
		return _clamp(f, 0.0, 0.97)
	var fa: float = loss.call("att")
	var fd: float = loss.call("def")
	for a in war["armies"]:
		if a["prov"] == prov and a["men"] > 0.0: a["men"] = _jround(a["men"] * (1.0 - (fa if a["side"] == "att" else fd)))
	var res := { "prov": prov, "won": won, "att0": ma, "def0": md, "odds": p, "lostA": fa, "lostD": fd, "week": war["week"], "how": how }
	var genLost := func(a: Dictionary) -> void:
		if not _t(a.get("gens")): return
		var took := 0.0
		for k in range(int(a["gens"])):
			if rnd.call() < SHIELD["capture"]: took += 1.0
		var w = null
		for x in war["armies"]:
			if x["prov"] == prov and x["side"] == won and x["men"] > 0.0: w = x; break
		war["log"].append("%s field generator%s lost at %s%s." % [_ns(a["gens"]), "s" if a["gens"] > 1.0 else "", P(war, prov)["name"], (", %s taken by the enemy" % _ns(took)) if _t(took) and w != null else ""])
		if _t(took) and w != null:
			if not _t(w.get("gens")): w["genWk"] = war["week"]
			w["gens"] = _or(w.get("gens"), 0.0) + took
		a["gens"] = 0.0
	var beaten: Array = war["armies"].filter(func(x): return x["prov"] == prov and x["side"] == lose and x["men"] > 0.0)
	for a in beaten:
		if lose == holder: genLost.call(a)
		var back: Array = neighbours(war["world"], prov).filter(func(n): return war["provs"][n]["own"] == a["side"] and not bySea(war["world"], prov, n))
		if back.size() > 0:
			a["prov"] = _sort(back, func(x, y): return sideMen(war, a["side"], y) - sideMen(war, a["side"], x))[0]
			if _t(a.get("gens")): a["genWk"] = war["week"]
		else:
			a["men"] = 0.0
			genLost.call(a)
	for a in war["armies"]:
		if a["men"] <= 0.0 and _t(a.get("cmdrs")) and a["cmdrs"].size() > 0:
			for c in a["cmdrs"]:
				var l: Dictionary = c.duplicate(true)
				l["side"] = a["side"]; l["prov"] = prov; l["week"] = war["week"]
				war["cmdrLost"].append(l)
				war["log"].append("%s is lost with the army at %s." % [c["name"], P(war, prov)["name"]])
			a["cmdrs"] = []
	if won == "att": take(war, prov, "att")
	elif holder == "att": take(war, prov, "def")
	war["log"].append("%s: %s%s (%s%% for the attacker; %s against %s)." % [P(war, prov)["name"], "the legions win" if won == "att" else "the garrison wins", " on the field" if how == "fought" else "", _ns(_jround(p * 100.0)), _loc(ma), _loc(md)])
	war["battles"].append(res)
	war["pending"] = _or(war.get("pending"), []).filter(func(b): return b["prov"] != prov)
	war["armies"] = war["armies"].filter(func(a): return a["men"] > 0.0)
	return res

static func other(side) -> String:
	return "def" if side == "att" else "att"
static func sideMen(war: Dictionary, side, prov) -> float:
	var s := 0.0
	for a in war["armies"]:
		s = s + (a["men"] if a["side"] == side and a["prov"] == prov else 0.0)
	return s
static func take(war: Dictionary, prov, side) -> void:
	var pr: Dictionary = war["provs"][prov]
	if pr["own"] == side: return
	pr["own"] = side
	pr["siege"] = 0.0
	if side == "att": pr["gun"] = 0.0
	if _t(pr["sh"]) and not _t(pr["sh"]["down"]) and pr["sh"]["own"] != side and cityLit(war, P(war, prov)):
		pr["sh"]["own"] = side
		pr["sh"]["taken"] = side == "att"
		war["log"].append("%s's shield generator is taken: its shield now covers %s." % [P(war, prov)["name"], "the legions" if side == "att" else "the garrison"])

# ---------------------------------------------------------------- shields
static var SHIELD := { "fire": 0.08, "support": 1.2, "capture": 0.4, "genFall": 0.15 }
static var SH_RANK := { "capital": 1.0, "city": 2.0, "port": 3.0 }
static func cityShieldAt(p: Dictionary, L: float) -> bool:
	return float(_or(SH_RANK.get(p["kind"]), 9.0)) <= L
static func orbitBy(war: Dictionary):
	if war.has("orbitBy"): return war["orbitBy"] # war.orbitBy !== undefined (a null is kept: nobody holds the orbit)
	return null if typeof(war.get("orbit")) == TYPE_BOOL and war["orbit"] == false else "att"
static func gensUp(war: Dictionary, side) -> float:
	var n := 0.0
	for a in war["armies"]:
		n = n + (a["gens"] if a["side"] == side and a.get("gens", 0.0) > 0.0 and war["week"] > _nn(a.get("genWk"), -1.0) else 0.0)
	return n
static func gensHeld(war: Dictionary, side) -> float:
	var n := 0.0
	for a in war["armies"]:
		n = n + (a["gens"] if a["side"] == side and a.get("gens", 0.0) > 0.0 else 0.0)
	return n
static func cityLit(war: Dictionary, p: Dictionary) -> bool:
	var pr: Dictionary = war["provs"][p["id"]]
	if not (_t(pr["sh"]) and not _t(pr["sh"]["down"])): return false
	if pr["sh"]["own"] == "att": return _t(pr["sh"].get("taken"))
	return cityShieldAt(p, _nn(war.get("shieldLit"), _nn(war.get("shieldL"), 0.0)))
static func coverOf(war: Dictionary, side, prov):
	var pr: Dictionary = war["provs"][prov]
	if _t(pr["sh"]) and pr["sh"]["own"] == side and pr["own"] == side and cityLit(war, P(war, prov)): return "city"
	if not (_t(war.get("dark")) and _t(war["dark"].get(side))):
		for a in war["armies"]:
			if a["side"] == side and a["prov"] == prov and a.get("gens", 0.0) > 0.0 and war["week"] > _nn(a.get("genWk"), -1.0): return "field"
	return null
static func cityShields(war: Dictionary, side) -> Array:
	var out := []
	for p in M(war)["provs"]:
		if coverOf(war, side, p["id"]) == "city": out.append(p["id"])
	return out
static func shieldedAgainst(war: Dictionary, side, prov) -> bool:
	var pr: Dictionary = war["provs"][prov]
	return pr["own"] != side and coverOf(war, pr["own"], prov) == "city"
static func support(war: Dictionary, side, prov) -> float:
	return SHIELD["support"] if orbitBy(war) == side and not _t(coverOf(war, war["provs"][prov]["own"], prov)) else 1.0
static func orbitalFire(war: Dictionary) -> void:
	var by = orbitBy(war)
	if not _t(by): return
	var foe := other(by)
	var hit := {}
	for a in war["armies"]:
		if a["side"] == foe and a["men"] > 0.0 and not _t(coverOf(war, foe, a["prov"])):
			var n := _jround(a["men"] * SHIELD["fire"])
			a["men"] -= n
			hit[a["prov"]] = float(_or(hit.get(a["prov"]), 0.0)) + n
	var total := 0.0
	for v in hit.values(): total = total + v
	if _t(total):
		var names := []
		for id in hit.keys(): names.append(P(war, id)["name"])
		war["log"].append("Orbital fire on %s in the open: %s killed (%s)." % ["the garrison" if foe == "def" else "the legions", _loc(total), ", ".join(names)])
	for a in war["armies"]:
		if a["men"] <= 0.0 and _t(a.get("cmdrs")) and a["cmdrs"].size() > 0:
			for c in a["cmdrs"]:
				var l: Dictionary = c.duplicate(true)
				l["side"] = a["side"]; l["prov"] = a["prov"]; l["week"] = war["week"]
				war["cmdrLost"].append(l)
			a["cmdrs"] = []
	war["armies"] = war["armies"].filter(func(a): return a["men"] > 0.0)

# ---------------------------------------------------------------- fought battles (ground.js)
const FIELD_SCALE := 10.0
const SHELLS := 0.055
static func battleSpec(war: Dictionary, prov) -> Dictionary:
	var p := P(war, prov)
	var pr: Dictionary = war["provs"][prov]
	var holder: String = pr["own"]
	var foe := other(holder)
	var b = null
	for x in _or(war.get("pending"), []):
		if x["prov"] == prov: b = x; break
	var landing: bool = _t(b) and b["kind"] == "landing"
	var men := func(side): return _jround(sideMen(war, side, prov) * FIELD_SCALE * qual(war, side, prov))
	var cm := func(side):
		var cs := []
		for a in war["armies"]:
			if a["side"] == side and a["prov"] == prov:
				var l = leadOf(a)
				if _t(l): cs.append(l)
		var c = _first(_sort(cs, func(x, y): return float(_or(y.get("ar"), 1.0)) - float(_or(x.get("ar"), 1.0))))
		return c["name"] if _t(c) else null
	var f := func(side): return war["by"] if side == "att" else war["def"]
	var am: float = men.call(foe)
	var shells := _jround(am * SHELLS) if foe == "att" else 0.0
	var ch = coverOf(war, holder, prov)
	var cf = coverOf(war, foe, prov)
	var ob = orbitBy(war)
	var tt := func(sd): return "def" if sd == holder else ("att" if sd == foe else null)
	return {
		"world": war["world"], "mode": "drop" if landing else "field", "noSky": true, "maxT": 1800.0, "fleet": null,
		"site": { "id": p["id"], "name": p["name"], "kind": p["kind"], "terrain": p["terrain"], "field": p.get("field") == war["world"], "gen": ch == "city" },
		"shield": { "city": "def" if ch == "city" else null, "field": "def" if ch == "field" else ("att" if cf == "field" else null), "orbit": tt.call(ob), "support": SHIELD["support"] if _t(ob) and not _t(ch) else 1.0 },
		"att": { "f": f.call(foe), "leech": am - shells, "total": am, "shells": _jround(shells / 6.0), "storks": 0.0, "cmdr": cm.call(foe), "air": null },
		"def": { "f": f.call(holder), "men": men.call(holder), "garrison": sideMen(war, holder, prov), "fort": _or(pr["walls"], 0.0), "breach": _or(pr.get("breach"), 0.0), "gun": pr["gun"] if holder == "def" else 0.0, "shield": 0.0, "barracks": 0.0, "morale": 1.0, "cmdr": cm.call(holder), "air": null },
		"planet": { "prov": prov, "holder": holder, "foe": foe, "odds": oddsAt(war, prov) },
	}
static func settle(war: Dictionary, prov, r: Dictionary):
	var any := false
	for b in _or(war.get("pending"), []):
		if b["prov"] == prov: any = true; break
	if not any: return null
	var holder: String = war["provs"][prov]["own"]
	var foe := other(holder)
	var p := oddsAt(war, prov)
	var lf := _clamp(1.0 - r["attLeft"] / maxf(1.0, r["att0"]), 0.0, 1.0)
	var lh := _clamp(1.0 - r["defLeft"] / maxf(1.0, r["def0"]), 0.0, 1.0)
	return outcome(war, prov, foe if _t(r.get("won")) else holder, lf if foe == "att" else lh, lh if foe == "att" else lf, p, "fought", _t(r.get("genTaken")) and coverOf(war, holder, prov) == "city")

# ---------------------------------------------------------------- a war
static var nextId := 1.0
static func ids(war: Dictionary) -> void:
	for a in war["armies"]:
		if a["id"] >= nextId: nextId = a["id"] + 1.0
static func _nid() -> float:
	var v := nextId
	nextId += 1.0
	return v

static func newWar(spec: Dictionary):
	var m = MAPS.get(spec["world"])
	if not _t(m): return null
	var war := { "world": spec["world"], "shieldL": _or(spec.get("shield"), 0.0), "by": spec.get("by"), "def": spec.get("def"), "week": 0.0, "provs": {}, "armies": [], "log": [], "battles": [], "over": null, "orbit": true,
		"attQ": _or(spec.get("attQ"), 1.0), "defQ": _clamp(_nn(spec.get("loyalty"), 50.0) + 30.0, 40.0, 130.0) / 80.0 * TUNE["def"],
		"barracks": _or(spec.get("barracks"), 0.0), "recruit": _nn(spec.get("recruit"), null), "land0": 0.0, "loyalty": _nn(spec.get("loyalty"), 50.0), "pending": [], "cmdrLost": [], "levied": 0.0 }
	if spec.get("by") == null: war.erase("by")
	if spec.get("def") == null: war.erase("def")
	var g: float = spec["garrison"]
	var guns: float = _or(spec.get("gun"), 0.0)
	var fort: float = _or(spec.get("fort"), 0.0)
	for p in m["provs"]:
		war["provs"][p["id"]] = { "own": "def", "walls": (maxf(0.0, fort - (p["walls"] - 1.0)) + (1.0 if p["kind"] == "capital" else 0.0)) if _t(p.get("walls")) else 0.0,
			"gun": _jround(guns * _or(p.get("guns"), 0.0) * 10.0) / 10.0, "sh": { "own": "def", "down": false } if _t(SH_RANK.get(p["kind"])) else null, "siege": 0.0, "breach": 0.0 }
	for p in m["provs"]:
		war["armies"].append({ "id": _nid(), "side": "def", "prov": p["id"], "men": _jround(g * p["gar"]), "post": p["id"], "cmdrs": (_or(spec.get("defCmdrs"), [])).duplicate() if p["id"] == m["capital"] else [] })
	var gens: float = _or(spec.get("defGens"), 0.0)
	var open: Array = war["armies"].filter(func(a): return coverOf(war, "def", a["prov"]) != "city")
	for a in _sort(open, func(x, y): return y["men"] - x["men"]):
		if gens <= 0.0: break
		a["gens"] = 1.0; a["genWk"] = -1.0; gens -= 1.0
	return war

static func skyToll(war: Dictionary, prov) -> float:
	var pr: Dictionary = war["provs"][prov]
	var p := P(war, prov)
	if pr["own"] == "att": return 0.0
	return _clamp(pr["gun"] * 0.12 + (0.08 if p["kind"] == "capital" else 0.0) + pr["walls"] * 0.06, 0.0, 0.6)

static func land(war: Dictionary, plan: Array, rnd = null, opts := {}) -> Array:
	if rnd == null: rnd = math_random
	var defer: bool = _t(opts.get("defer"))
	ids(war)
	var out := []
	var shut := []
	for x in plan:
		if shieldedAgainst(war, "att", x["prov"]) and not shut.has(x["prov"]): shut.append(x["prov"])
	for x in plan:
		var prov = x["prov"]
		var troops = x.get("troops")
		if not _t(troops): continue
		var cmdrs: Array = _or(x.get("cmdrs"), [])
		var rain := false
		for c in cmdrs:
			if _t(c.get("t")) and _includes(c["t"], "rain"): rain = true; break
		var lost := _jround(troops * skyToll(war, prov) * (0.7 if rain else 1.0))
		var a := { "id": _nid(), "side": "att", "prov": prov, "men": troops - lost, "landed": war["week"], "cmdrs": cmdrs.duplicate() }
		if _t(x.get("gens")):
			a["gens"] = x["gens"]; a["genWk"] = war["week"]
		if shut.has(prov): a["outside"] = true
		war["armies"].append(a)
		war["land0"] += troops
		out.append({ "prov": prov, "troops": troops, "lost": lost, "outside": shut.has(prov) })
		war["log"].append("The Rain falls on %s%s: %s troops, %s lost in the sky." % [P(war, prov)["name"], ", outside its shield" if shut.has(prov) else "", _loc(troops), _loc(lost)])
	var provs := []
	for x in plan:
		if not provs.has(x["prov"]): provs.append(x["prov"])
	for prov in provs:
		merge(war, prov)
		if shut.has(prov): continue
		if sideMen(war, "att", prov) > 0.0 and sideMen(war, "def", prov) > 0.0:
			war["pending"].append({ "prov": prov, "kind": "landing" })
			if not defer: resolve(war, prov, rnd)
		elif sideMen(war, "att", prov) > 0.0: take(war, prov, "att")
	merge(war)
	return out

static func merge(war: Dictionary, only = null) -> void:
	var seen := {}
	for a in war["armies"]:
		if a["men"] <= 0.0 or (_t(only) and a["prov"] != only): continue
		var k: String = a["side"] + ":" + a["prov"]
		var b = seen.get(k)
		if b != null:
			b["men"] += a["men"]; a["men"] = 0.0
			if _t(a.get("cmdrs")) and a["cmdrs"].size() > 0:
				b["cmdrs"] = _or(b.get("cmdrs"), []) + a["cmdrs"]; a["cmdrs"] = []
			b["hungry"] = maxf(_or(b.get("hungry"), 0.0), _or(a.get("hungry"), 0.0))
			if _t(a.get("gens")):
				if not _t(b.get("gens")): _put(b, "genWk", a.get("genWk"))
				else: b["genWk"] = minf(_nn(b.get("genWk"), -1.0), _nn(a.get("genWk"), -1.0))
				b["gens"] = _or(b.get("gens"), 0.0) + a["gens"]; a["gens"] = 0.0
			# b.outside = b.outside || a.outside (an undefined result leaves no key)
			if not _t(b.get("outside")):
				if a.has("outside"): b["outside"] = a["outside"]
				else: b.erase("outside")
		else: seen[k] = a
	war["armies"] = war["armies"].filter(func(x): return x["men"] > 0.0)

static func _put(d: Dictionary, k: String, v) -> void: # d[k] = v, where v may be undefined (null from .get on a missing key)
	if v == null: d.erase(k)
	else: d[k] = v

static func order(war: Dictionary, id, to, men = null, cmdrIds = null) -> bool:
	ids(war)
	var a = null
	for x in war["armies"]:
		if x["id"] == id: a = x; break
	if a == null or not reach(war, a).has(to): return false
	if a["side"] == "def" and sideMen(war, "att", a["prov"]) > 0.0: return false
	if _t(men) and men < a["men"]:
		var cids: Array = _or(cmdrIds, [])
		var go: Array = _or(a.get("cmdrs"), []).filter(func(c): return _includes(cids, c["id"]))
		var b := { "id": _nid(), "side": a["side"], "prov": a["prov"], "men": men }
		if a.has("post"): b["post"] = a["post"]
		b["cmdrs"] = go
		b["hungry"] = _or(a.get("hungry"), 0.0)
		a["cmdrs"] = _or(a.get("cmdrs"), []).filter(func(c):
			for g in go:
				if is_same(g, c): return false
			return true)
		a["men"] -= men
		war["armies"].append(b)
		b["to"] = to
	else: a["to"] = to
	return true

static func supplied(war: Dictionary, side) -> Dictionary:
	var src := []
	for id in war["provs"].keys():
		var p := P(war, id)
		var pr: Dictionary = war["provs"][id]
		if pr["own"] != side: continue
		if (p["kind"] == "capital" or p["kind"] == "city" or p["kind"] == "port") if side == "def" else _t(war["orbit"]): src.append(id)
	var ok := {}
	for id in src: ok[id] = true
	var q := src.duplicate()
	while q.size() > 0:
		var id = q.pop_front()
		for n in neighbours(war["world"], id):
			if not ok.has(n) and war["provs"][n]["own"] == side:
				ok[n] = true; q.append(n)
	return ok

static func weekTick(war: Dictionary, opts := {}):
	var ai: Dictionary = opts.get("ai", {})
	var rnd = opts.get("rnd", math_random)
	var orbit = opts.get("orbit", true)
	if _t(war["over"]): return war["over"]
	weekMoves(war, { "ai": ai, "orbit": orbit })
	for b in war["pending"].duplicate(): resolve(war, b["prov"], rnd)
	return weekEnd(war)

static func resolve(war: Dictionary, prov, rnd = null):
	if rnd == null: rnd = math_random
	var r = fight(war, prov, rnd)
	war["pending"] = war["pending"].filter(func(b): return b["prov"] != prov)
	return r

static func weekMoves(war: Dictionary, opts := {}) -> Array:
	var ai: Dictionary = opts.get("ai", {})
	var orbit = opts.get("orbit", true)
	ids(war)
	if _t(war["over"]): return []
	war["week"] += 1.0
	war["orbit"] = orbit
	war["battles"] = []
	war["pending"] = []
	for side in ["att", "def"]:
		if _t(ai.get(side)):
			for o in ai[side].call(war, side):
				order(war, o[0], o[1], o[2] if o.size() > 2 else null, o[3] if o.size() > 3 else null)
	for a in war["armies"]:
		if _t(a.get("to")):
			for b in war["armies"]:
				if _t(b.get("to")) and b["side"] != a["side"] and b["prov"] == a["to"] and b["to"] == a["prov"]:
					b["to"] = null; break
	for a in war["armies"]:
		if _t(a.get("to")):
			a["prov"] = a["to"]; a["to"] = null
			if _t(a.get("gens")): a["genWk"] = war["week"]
	merge(war)
	for id in war["provs"].keys():
		var fa := sideMen(war, "att", id)
		var fd := sideMen(war, "def", id)
		if _t(fa) and _t(fd):
			var pr: Dictionary = war["provs"][id]
			if pr["own"] == "def" and _t(pr["walls"]) and fa < fd * 2.2 and _or(pr.get("siege"), 0.0) < 2.0:
				pr["siege"] = _or(pr.get("siege"), 0.0) + 1.0
				pr["breach"] = minf(0.8, _or(pr.get("breach"), 0.0) + 0.3 + (0.15 if stackHas(war, "att", id, "butcher") or stackHas(war, "att", id, "breacher") else 0.0))
				war["log"].append("%s is besieged (week %s)." % [P(war, id)["name"], _ns(pr["siege"])])
				continue
			war["pending"].append({ "prov": id, "kind": "field" })
		elif _t(fa) and war["provs"][id]["own"] == "def":
			take(war, id, "att"); war["log"].append("%s is taken unopposed." % P(war, id)["name"])
		elif _t(fd) and war["provs"][id]["own"] == "att":
			take(war, id, "def"); war["log"].append("The garrison retakes %s." % P(war, id)["name"])
	merge(war)
	return war["pending"]

static func weekEnd(war: Dictionary):
	ids(war)
	if _t(war["over"]): return war["over"]
	for b in war["pending"].duplicate(): resolve(war, b["prov"])
	merge(war)
	orbitalFire(war)
	for side in ["att", "def"]:
		var ok := supplied(war, side)
		for a in war["armies"]:
			if _t(a.get("outside")): a["outside"] = false
			elif a["side"] == side and not ok.has(a["prov"]):
				var k := 0.0 if hasT(a, "quarter") else (0.1 if side == "att" else 0.05)
				a["men"] = _jround(a["men"] * (1.0 - k))
				a["hungry"] = _or(a.get("hungry"), 0.0) + 1.0
			elif a["side"] == side: a["hungry"] = 0.0
	var rec: float = _nn(war.get("recruit"), 150.0 + 100.0 * war["barracks"])
	var held := []
	for p in M(war)["provs"]:
		if war["provs"][p["id"]]["own"] == "def" and (p["kind"] == "capital" or p["kind"] == "city" or p["kind"] == "port"): held.append(p)
	var popHeld := 0.0
	for p in held: popHeld = popHeld + p["pop"]
	for p in held:
		var n := _jround(rec * p["pop"] / maxf(0.01, popHeld) * minf(1.0, popHeld / 0.5))
		if n > 0.0:
			var g = null
			for a in war["armies"]:
				if a["side"] == "def" and a["prov"] == p["id"]: g = a; break
			if g != null: g["men"] += n
			else: war["armies"].append({ "id": _nid(), "side": "def", "prov": p["id"], "men": n, "post": p["id"] })
	var lev0: float = war["levied"]
	for p in M(war)["provs"]:
		if war["provs"][p["id"]]["own"] != "att" or not (p["kind"] == "capital" or p["kind"] == "city" or p["kind"] == "port"): continue
		var n := _jround(LEVY["k"] * p["pop"] * _clamp(1.3 - war["loyalty"] / 100.0, 0.3, 1.3) * (2.0 if stackHas(war, "att", p["id"], "beloved") else 1.0))
		if n <= 0.0: continue
		var g = null
		for a in war["armies"]:
			if a["side"] == "att" and a["prov"] == p["id"]: g = a; break
		if g != null: g["men"] += n
		else: war["armies"].append({ "id": _nid(), "side": "att", "prov": p["id"], "men": n, "cmdrs": [] })
		war["levied"] += n
	if war["levied"] > lev0: war["log"].append("The captured cities raise %s levies." % _loc(war["levied"] - lev0))
	merge(war)
	return check(war)

static var LEVY := { "k": 500.0 }
static func menOf(war: Dictionary, side) -> float:
	var s := 0.0
	for a in war["armies"]:
		s = s + (a["men"] if a["side"] == side else 0.0)
	return s
static func popOf(war: Dictionary, side) -> float:
	var s := 0.0
	for p in M(war)["provs"]:
		s = s + (p["pop"] if war["provs"][p["id"]]["own"] == side else 0.0)
	return s
static func check(war: Dictionary):
	var cap = M(war)["capital"]
	var am := menOf(war, "att")
	var dm := menOf(war, "def")
	war["hopeless"] = (_or(war.get("hopeless"), 0.0) + 1.0) if am < dm * 0.2 and popOf(war, "att") < 0.5 else 0.0
	var owl := []
	for id in war["provs"].keys(): owl.append(war["provs"][id]["own"])
	var owners := ",".join(owl)
	var attWon := false
	for b in _or(war.get("battles"), []):
		if b["won"] == "att": attWon = true; break
	war["still"] = (_or(war.get("still"), 0.0) + 1.0) if owners == war.get("owners") and not attWon else 0.0
	war["owners"] = owners
	if am <= 0.0: war["over"] = { "won": "def", "why": "The legions on the planet are destroyed.", "week": war["week"] }
	elif war["hopeless"] >= 3.0: war["over"] = { "won": "def", "why": "What is left of the legions lays down its arms.", "week": war["week"] }
	elif war["still"] >= 8.0 and war["provs"][cap]["own"] != "att": war["over"] = { "won": "def", "why": "The war bogs down: the legions are taken off the planet.", "week": war["week"], "withdrawn": am }
	elif war["provs"][cap]["own"] == "att" and popOf(war, "att") >= 0.6: war["over"] = { "won": "att", "why": "%s has fallen, and most of %s with it." % [P(war, cap)["name"], M(war)["name"]], "week": war["week"] }
	elif dm <= 0.0 and popOf(war, "att") >= 0.4: war["over"] = { "won": "att", "why": "The garrison is gone.", "week": war["week"] }
	if _t(war["over"]): war["log"].append(war["over"]["why"])
	return war["over"]

# ---------------------------------------------------------------- the stand-in commander
static func distFrom(war: Dictionary, from) -> Dictionary:
	var d := { from: 0.0 }
	var q := [from]
	while q.size() > 0:
		var id = q.pop_front()
		for n in neighbours(war["world"], id):
			if d.get(n) == null:
				d[n] = d[id] + 1.0; q.append(n)
	return d
static var STAND := { "strike": 0.7, "sally": 1.0, "breach": 0.6, "bold": 0.1, "boldMin": 0.6, "lift": 0.35, "rally": 0.8 }

static func standIn(war: Dictionary, side) -> Array:
	var out := []
	var cap = M(war)["capital"]
	var mine: Array = war["armies"].filter(func(a): return a["side"] == side and a["men"] > 0.0 and not _t(a.get("to")))
	var foe := "def" if side == "att" else "att"
	var foeAt := func(id) -> float: return sideMen(war, foe, id)
	if side == "att":
		var goal = cap
		if war["provs"][cap]["own"] == "att":
			var rest: Array = M(war)["provs"].filter(func(p): return war["provs"][p["id"]]["own"] != "att")
			var g = _first(_sort(rest, func(x, y): return y["pop"] - x["pop"]))
			goal = g["id"] if g != null else null
		if not _t(goal): return out
		var dg := distFrom(war, goal)
		var joint := func(n) -> float:
			var t := 0.0
			for b in mine:
				t = t + (b["men"] if not _t(foeAt.call(b["prov"])) and _dg(dg, n) < _dg(dg, b["prov"]) and reach(war, b).has(n) else 0.0)
			return t
		var urge := maxf(0.0, _or(war.get("still"), 0.0) - 1.0)
		var bold := maxf(STAND["boldMin"], 1.0 - STAND["bold"] * urge)
		var big = _first(_sort(mine.duplicate(), func(x, y): return y["men"] - x["men"]))
		var dB := distFrom(war, big["prov"]) if big != null else {}
		for a in mine:
			var here := power(war, "att", a["prov"], a["men"])
			var opts := reach(war, a)
			if _t(foeAt.call(a["prov"])):
				var pr: Dictionary = war["provs"][a["prov"]]
				if pr["own"] == "def" and _t(pr["walls"]):
					var wk := JM.jpow(WALL, pr["walls"] * (1.0 - minf(0.8, _or(pr.get("breach"), 0.0) + (0.3 if _or(pr.get("siege"), 0.0) < 2.0 else 0.0)))) / wallsK(war, P(war, a["prov"]))
					if oddsOf(power(war, "att", a["prov"], sideMen(war, "att", a["prov"])), power(war, "def", a["prov"], foeAt.call(a["prov"])) * wk) < STAND["lift"]:
						var backs: Array = opts.filter(func(n): return not _t(foeAt.call(n)) and not bySea(war["world"], a["prov"], n))
						var back = _first(_sort(backs, func(x, y):
							var v := _b(war["provs"][y]["own"] == "att") - _b(war["provs"][x]["own"] == "att")
							return v if _t(v) else _dg(dg, x) - _dg(dg, y)))
						if _t(back): out.append([a["id"], back])
				continue
			var beat := func(n) -> bool:
				var fd: float = foeAt.call(n)
				var pr: Dictionary = war["provs"][n]
				if not _t(fd): return true
				var wk := (JM.jpow(WALL, pr["walls"] * (1.0 - maxf(_or(pr.get("breach"), 0.0), STAND["breach"]))) / wallsK(war, P(war, n))) if _t(pr["walls"]) and pr["own"] == "def" else 1.0
				var us := maxf(here, power(war, "att", n, joint.call(n))) if _dg(dg, n) < _dg(dg, a["prov"]) and not _t(foeAt.call(a["prov"])) else here
				return us > power(war, "def", n, fd) * wk * (0.9 if _t(pr["walls"]) else 1.1) * bold
			var steps: Array = opts.filter(func(n): return _dg(dg, n) < _dg(dg, a["prov"]) and beat.call(n))
			var step = _first(_sort(steps, func(x, y):
				var v := _dg(dg, x) - _dg(dg, y)
				return v if _t(v) else foeAt.call(x) - foeAt.call(y)))
			if _t(step):
				out.append([a["id"], step]); continue
			var frees: Array = opts.filter(func(n): return war["provs"][n]["own"] == "def" and not _t(foeAt.call(n)) and not bySea(war["world"], a["prov"], n))
			var free = _first(_sort(frees, func(x, y): return P(war, y)["pop"] - P(war, x)["pop"]))
			if _t(free) and here > 0.0 and not _t(foeAt.call(a["prov"])):
				out.append([a["id"], free]); continue
			if _t(urge) and not is_same(a, big) and not _t(foeAt.call(a["prov"])):
				var ns: Array = opts.filter(func(n): return _dg(dB, n) < _dg(dB, a["prov"]) and not bySea(war["world"], a["prov"], n) and beat.call(n))
				var n = _first(_sort(ns, func(x, y): return _dg(dB, x) - _dg(dB, y)))
				if _t(n): out.append([a["id"], n])
	else:
		var sent := {} # army ids
		var stacks: Array = war["provs"].keys().filter(func(id): return _t(foeAt.call(id)))
		_sort(stacks, func(x, y): return foeAt.call(x) - foeAt.call(y))
		for e in stacks:
			var exposed := func(a) -> bool:
				var k = P(war, a["prov"])["kind"]
				if not (a["prov"] != cap and (k == "city" or k == "port")): return false
				for n in neighbours(war["world"], a["prov"]):
					if n != e and _t(foeAt.call(n)): return true
				return false
			var pe := power(war, "att", e, foeAt.call(e))
			var near: Array = mine.filter(func(a): return not sent.has(a["id"]) and reach(war, a).has(e) and not bySea(war["world"], a["prov"], e) and not exposed.call(a))
			var part := func(a) -> float:
				if a["prov"] != cap: return a["men"]
				if not _t(STAND["sally"]): return 0.0
				var oth := 0.0
				for n in neighbours(war["world"], cap):
					if n != e: oth = maxf(oth, power(war, "att", n, foeAt.call(n)))
				return _jround(maxf(0.0, minf(a["men"] * 0.6, a["men"] - oth / maxf(0.01, native(war, cap, "def") * war["defQ"]) * 1.1)))
			var men := 0.0
			for a in near: men = men + part.call(a)
			men = men + sideMen(war, "def", e)
			if not _t(men): continue
			if 1.0 - oddsOf(pe, power(war, "def", e, men)) >= STAND["strike"]:
				for a in near:
					var m: float = part.call(a)
					if m <= 0.0: continue
					out.append([a["id"], e, m] if m < a["men"] else [a["id"], e])
					sent[a["id"]] = true
		var dc := distFrom(war, cap)
		var threat := func(id) -> float:
			var s := 0.0
			for n in neighbours(war["world"], id): s = maxf(s, power(war, "att", n, foeAt.call(n)))
			return s + power(war, "att", id, foeAt.call(id))
		if war["provs"][cap]["own"] == "def" and threat.call(cap) > power(war, "def", cap, sideMen(war, "def", cap)) * STAND["rally"]:
			for a in mine:
				if sent.has(a["id"]) or a["prov"] == cap or _t(foeAt.call(a["prov"])) or not reach(war, a).has(cap) or bySea(war["world"], a["prov"], cap): continue
				out.append([a["id"], cap]); sent[a["id"]] = true
		for a in mine:
			if sent.has(a["id"]) or a["prov"] == cap: continue
			var enemyNext := 0.0
			for n in neighbours(war["world"], a["prov"]): enemyNext = maxf(enemyNext, power(war, "att", n, foeAt.call(n)))
			if enemyNext > power(war, "def", a["prov"], a["men"]) * 1.1:
				var backs: Array = reach(war, a).filter(func(n): return war["provs"][n]["own"] == "def" and not _t(foeAt.call(n)) and not bySea(war["world"], a["prov"], n))
				var back = _first(_sort(backs, func(x, y): return _dg(dc, x) - _dg(dc, y)))
				if _t(back) and _dg(dc, back) < _dg(dc, a["prov"]): out.append([a["id"], back])
	return out

# ---------------------------------------------------------------- helpers for the map screen
static func preview(war: Dictionary, a: Dictionary, to, men = null) -> Dictionary:
	if men == null: men = a["men"]
	var foe := "def" if a["side"] == "att" else "att"
	var fm := sideMen(war, foe, to)
	var own: bool = war["provs"][to]["own"] == a["side"]
	if not _t(fm): return { "kind": "join" if own else "take", "odds": 1.0 }
	var mine: float = men + sideMen(war, a["side"], to)
	var pr: Dictionary = war["provs"][to]
	if a["side"] == "att" and pr["own"] == "def" and _t(pr["walls"]) and mine < fm * 2.2 and _or(pr.get("siege"), 0.0) < 2.0:
		return { "kind": "siege", "odds": null, "weeks": 2.0 - _or(pr.get("siege"), 0.0) }
	var pa := power(war, "att", to, mine if a["side"] == "att" else fm)
	var pd := power(war, "def", to, fm if a["side"] == "att" else mine)
	var p := oddsOf(pa, pd)
	return { "kind": "fight", "odds": p if a["side"] == "att" else 1.0 - p, "foe": fm }

static func suggestPlan(spec: Dictionary, n := 30) -> Array:
	var m = MAPS.get(spec["world"])
	if not _t(m): return []
	var T: float = spec["troops"]
	var cand := []
	for p in m["provs"]: cand.append([{ "prov": p["id"], "troops": T }])
	for ab in m["roads"]:
		for k in [0.6, 0.4]:
			cand.append([{ "prov": ab[0], "troops": _jround(T * k) }, { "prov": ab[1], "troops": T - _jround(T * k) }])
	var best = null
	for plan in cand:
		var f := forecast(spec, plan, n)
		var sc: float = f["win"] - f["weeks"] * 0.004
		if best == null or sc > best["sc"]: best = { "plan": plan, "sc": sc, "f": f }
	return best["plan"]

# ---------------------------------------------------------------- for the globe
# An equirectangular province-id map: for each texel, the province whose seat is nearest on the sphere; 255 = sea.
static func provMap(world, W: int, H: int, landFn = null) -> PackedByteArray:
	var m: Dictionary = MAPS[world]
	var seats := []
	for p in m["provs"]: seats.append(vec(p["lat"], p["lon"]))
	var out := PackedByteArray()
	out.resize(W * H)
	for j in range(H):
		var lat := 90.0 - (j + 0.5) / H * 180.0
		for i in range(W):
			var lon := (i + 0.5) / W * 360.0 - 180.0
			if landFn != null and not landFn.call(lat, lon, i, j):
				out[j * W + i] = 255; continue
			var v := vec(lat, lon)
			var b := 0
			var bd := -2.0
			for k in range(seats.size()):
				var s: Array = seats[k]
				var d: float = s[0] * v[0] + s[1] * v[1] + s[2] * v[2]
				if d > bd: bd = d; b = k
			out[j * W + i] = b
	return out

# ---------------------------------------------------------------- the odds of a Rain, by playing it out
static var FORECAST := { "def": 1.09 }
static func forecast(spec: Dictionary, plan: Array, n := 200) -> Dictionary:
	var won := 0.0
	var weeks := 0.0
	var lost := 0.0
	var both := { "att": standIn, "def": standIn }
	for k in range(1, n + 1):
		var rnd := lcg(k * 7919 + 13)
		var war: Dictionary = newWar(spec)
		war["defQ"] *= FORECAST["def"]
		land(war, plan, rnd); weekEnd(war)
		while not _t(war["over"]) and war["week"] < 40.0: weekTick(war, { "ai": both, "rnd": rnd })
		if _t(war["over"]) and war["over"]["won"] == "att": won += 1.0
		weeks += war["over"]["week"] if _t(war["over"]) else 40.0
		lost += war["land0"] - menOf(war, "att")
	return { "win": won / n, "weeks": weeks / n, "lost": _jround(lost / n) }

static func forecastWar(war: Dictionary, plan = null, n := 100) -> Dictionary:
	var won := 0.0
	var weeks := 0.0
	var both := { "att": standIn, "def": standIn }
	for k in range(1, n + 1):
		var rnd := lcg(k * 7919 + 13)
		var x: Dictionary = war.duplicate(true)
		x["defQ"] *= FORECAST["def"]
		if _t(plan): land(x, plan, rnd)
		for b in x["pending"].duplicate(): resolve(x, b["prov"], rnd)
		while not _t(x["over"]) and x["week"] < 40.0: weekTick(x, { "ai": both, "rnd": rnd })
		if _t(x["over"]) and x["over"]["won"] == "att": won += 1.0
		weeks += (x["over"]["week"] if _t(x["over"]) else 40.0) - war["week"]
	return { "win": won / n, "weeks": weeks / n }

# ================================================================ THE AI'S COMMANDER
static func sideOf(s) -> String:
	return "def" if s == "att" else "att"

static func _planKey(plan: Array) -> String: # JSON.stringify of a plan: [[id, "prov", men?], ...]
	var parts := []
	for o in plan:
		var e := []
		for v in o: e.append(("\"%s\"" % v) if typeof(v) == TYPE_STRING else _ns(v))
		parts.append("[" + ",".join(e) + "]")
	return "[" + ",".join(parts) + "]"

static func aiPlans(war: Dictionary, side) -> Array:
	var foe := sideOf(side)
	var cap = M(war)["capital"]
	var mine: Array = war["armies"].filter(func(a): return a["side"] == side and a["men"] > 0.0 and not _t(a.get("to")))
	var foeAt := func(id) -> float: return sideMen(war, foe, id)
	var plans := [standIn(war, side), []]
	if mine.is_empty(): return plans
	if side == "att":
		for th in [0.5, 0.65]:
			var sent := {}
			var out := []
			for a in _sort(mine.duplicate(), func(x, y): return y["men"] - x["men"]):
				if _t(foeAt.call(a["prov"])): continue
				var best = null
				var bs := 0.0
				for n in reach(war, a):
					var fd: float = foeAt.call(n)
					var pr: Dictionary = war["provs"][n]
					var here: float = _or(sent.get(n), 0.0) + sideMen(war, "att", n) + a["men"]
					if pr["own"] == "att" and not _t(fd): continue
					if _t(fd) and pr["own"] == "def" and _t(pr["walls"]) and here < fd * 2.2 and _or(pr.get("siege"), 0.0) < 2.0: continue
					var p := oddsOf(power(war, "att", n, here), power(war, "def", n, fd)) if _t(fd) else 1.0
					if p < th: continue
					var sc: float = P(war, n)["pop"] * (3.0 if n == cap else 1.0) * p
					if sc > bs:
						bs = sc; best = n
				if _t(best):
					out.append([a["id"], best]); sent[best] = _or(sent.get(best), 0.0) + a["men"]
			plans.append(out)
		var big = _sort(mine.duplicate(), func(x, y): return y["men"] - x["men"])[0]
		var dB := distFrom(war, big["prov"])
		var dC := distFrom(war, cap)
		var mass := []
		for a in mine:
			if is_same(a, big): continue
			var ns: Array = reach(war, a).filter(func(n): return _dg(dB, n) < _dg(dB, a["prov"]) and not bySea(war["world"], a["prov"], n))
			var n = _first(_sort(ns, func(x, y): return _dg(dB, x) - _dg(dB, y)))
			if _t(n): mass.append([a["id"], n])
		plans.append(mass)
		var capO := []
		for a in mine:
			var ns: Array = reach(war, a).filter(func(n): return _dg(dC, n) < _dg(dC, a["prov"]))
			var n = _first(_sort(ns, func(x, y):
				var v := _dg(dC, x) - _dg(dC, y)
				return v if _t(v) else foeAt.call(x) - foeAt.call(y)))
			if _t(n): capO.append([a["id"], n])
		plans.append(capO)
		var took := {}
		var spread := []
		for a in mine:
			if _t(foeAt.call(a["prov"])): continue
			var ns: Array = reach(war, a).filter(func(n): return war["provs"][n]["own"] == "def" and not _t(foeAt.call(n)) and not took.has(n))
			var n = _first(_sort(ns, func(x, y): return P(war, y)["pop"] - P(war, x)["pop"]))
			if _t(n): took[n] = true
			if _t(n): spread.append([a["id"], n])
		plans.append(spread)
	else:
		var part := func(a, e) -> float:
			if a["prov"] != cap: return a["men"]
			var oth := 0.0
			for n in neighbours(war["world"], cap):
				if n != e: oth = maxf(oth, power(war, "att", n, foeAt.call(n)))
			return _jround(maxf(0.0, minf(a["men"] * 0.7, a["men"] - oth / maxf(0.01, native(war, cap, "def") * war["defQ"]) * 1.05)))
		for th in [0.55, 0.7]:
			var sent := {}
			var out := []
			var stacks: Array = war["provs"].keys().filter(func(id): return _t(foeAt.call(id)))
			_sort(stacks, func(x, y): return power(war, "att", x, foeAt.call(x)) - power(war, "att", y, foeAt.call(y)))
			for e in stacks:
				var near: Array = mine.filter(func(a): return not sent.has(a["id"]) and not _t(foeAt.call(a["prov"])) and reach(war, a).has(e) and not bySea(war["world"], a["prov"], e))
				var men := 0.0
				for a in near: men = men + part.call(a, e)
				men = men + sideMen(war, "def", e)
				if not _t(men): continue
				var p := 1.0 - oddsOf(power(war, "att", e, foeAt.call(e)), power(war, "def", e, men))
				if p < th: continue
				for a in near:
					var m: float = part.call(a, e)
					if m <= 0.0: continue
					out.append([a["id"], e, m] if m < a["men"] else [a["id"], e])
					sent[a["id"]] = true
			plans.append(out)
		var dC := distFrom(war, cap)
		var close := []
		for a in mine:
			if a["prov"] == cap or _t(foeAt.call(a["prov"])): continue
			var ns: Array = reach(war, a).filter(func(n): return war["provs"][n]["own"] == "def" and not _t(foeAt.call(n)) and _dg(dC, n) < _dg(dC, a["prov"]) and not bySea(war["world"], a["prov"], n))
			var n = _first(_sort(ns, func(x, y): return _dg(dC, x) - _dg(dC, y)))
			if _t(n): close.append([a["id"], n])
		plans.append(close)
	var anyGens := false
	for a in mine:
		if a.get("gens", 0.0) > 0.0: anyGens = true; break
	if anyGens:
		var keep := {}
		for a in mine:
			if a.get("gens", 0.0) > 0.0: keep[a["id"]] = true
		plans.append(plans[0].filter(func(o): return not keep.has(o[0])))
	if side == "att":
		var sh: Array = war["provs"].keys().filter(func(id): return war["provs"][id]["own"] == "def" and coverOf(war, "def", id) == "city")
		for t in sh:
			var go: Array = mine.filter(func(a): return not _t(foeAt.call(a["prov"])) and reach(war, a).has(t) and not bySea(war["world"], a["prov"], t))
			if go.size() > 0: plans.append(go.map(func(a): return [a["id"], t]))
	var seen := {}
	var outp := []
	for p in plans:
		var k := _planKey(p)
		if seen.has(k): continue
		seen[k] = true; outp.append(p)
	return outp

static var AI_PLANET := { "defend": true, "n": 12.0, "jitter": 1.0 }
static func jitter(k: int) -> Dictionary:
	var keep := STAND.duplicate()
	var r := lcg((k * 2654435761) & 0xFFFFFFFF)
	var J: float = AI_PLANET["jitter"]
	STAND["strike"] = keep["strike"] + (r.call() - 0.5) * 0.3 * J
	STAND["bold"] = maxf(0.0, keep["bold"] + (r.call() - 0.5) * 0.2 * J)
	STAND["lift"] = keep["lift"] + (r.call() - 0.5) * 0.3 * J
	STAND["rally"] = keep["rally"] * (1.0 + (r.call() - 0.5) * 0.5 * J)
	STAND["breach"] = minf(0.8, maxf(0.2, keep["breach"] + (r.call() - 0.5) * 0.4 * J))
	STAND["sally"] = 0.0 if r.call() < 0.25 * J else keep["sally"]
	return keep

static func aiPlanet(war: Dictionary, side, opts := {}) -> Array:
	var defend = opts.get("defend", AI_PLANET["defend"])
	var n: int = int(opts.get("n", AI_PLANET["n"]))
	if _t(war["over"]): return []
	if side == "def" and not _t(defend): return standIn(war, side)
	var plans := aiPlans(war, side)
	if plans.size() == 1: return plans[0]
	var foe := sideOf(side)
	var foeOrdered := false
	for a in war["armies"]:
		if a["side"] == foe and _t(a.get("to")): foeOrdered = true; break
	var seed0: int = (int(war["week"]) * 104729 + war["armies"].size() * 31 + 17) & 0xFFFFFFFF
	var both := { "att": standIn, "def": standIn }
	var none := func(_w, _s): return []
	var best = plans[0]
	var bs := -1.0
	for plan in plans:
		var sc := 0.0
		var mine := func(_w, _s): return plan
		for k in range(1, n + 1):
			var r := lcg((seed0 + k * 7919) & 0xFFFFFFFF)
			var x: Dictionary = war.duplicate(true)
			x["week"] -= 1.0
			var ai := { side: mine, foe: none if foeOrdered else standIn }
			var keep = jitter(k) if _t(AI_PLANET["jitter"]) else null
			weekMoves(x, { "ai": ai, "orbit": x["orbit"] })
			for b in x["pending"].duplicate(): resolve(x, b["prov"], r)
			weekEnd(x)
			while not _t(x["over"]) and x["week"] < 40.0: weekTick(x, { "ai": both, "rnd": r, "orbit": x["orbit"] })
			if keep != null: STAND.merge(keep, true)
			var won: bool = (x["over"]["won"] == side) if _t(x["over"]) else side == "def"
			sc += (1.0 if won else 0.0) - (x["over"]["week"] if _t(x["over"]) else 40.0) * 0.002
		if sc > bs + 1e-9:
			bs = sc; best = plan
	return best
