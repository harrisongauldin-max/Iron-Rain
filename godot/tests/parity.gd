# GD1 parity, the Godot side (claude/godot-trial.md). Replays the wars in a dump from godot/tests/parity_dump.mjs with
# godot/rules/planet_war.gd and compares every week's state field by field; it also compares the legate's plans, their
# forecasts and the province map. Prints, for each war that differs, the first field that diverges.
#   godot --headless --path godot -s res://tests/parity.gd -- --dump /tmp/parity.jsonl [--report /tmp/parity.txt]
# Exit code: 0 when every war is identical, 1 otherwise.
extends SceneTree

const PW = preload("res://rules/planet_war.gd")

func _arg(k: String, d: String) -> String:
	var a := OS.get_cmdline_user_args()
	var i := a.find("--" + k)
	return a[i + 1] if i >= 0 and i + 1 < a.size() else d

# the canonical form (as parity_dump.mjs's enc): whole numbers as numbers, any other number as "f:" + its 8 bytes in hex
static func enc(v):
	match typeof(v):
		TYPE_FLOAT, TYPE_INT:
			var f := float(v)
			if f == floor(f) and absf(f) < 9007199254740992.0: return f
			var b := PackedByteArray(); b.resize(8); b.encode_double(0, f)
			return "f:" + b.hex_encode()
		TYPE_ARRAY:
			var o := []
			for x in v: o.append(enc(x))
			return o
		TYPE_DICTIONARY:
			var o := {}
			for k in v.keys(): o[k] = enc(v[k])
			return o
		TYPE_PACKED_BYTE_ARRAY:
			return v.hex_encode()
	return v

static func dec(v):
	match typeof(v):
		TYPE_STRING:
			if v.begins_with("f:") and v.length() == 18:
				return v.substr(2).hex_decode().decode_double(0)
			return v
		TYPE_ARRAY:
			var o := []
			for x in v: o.append(dec(x))
			return o
		TYPE_DICTIONARY:
			var o := {}
			for k in v.keys(): o[k] = dec(v[k])
			return o
	return v

# the first difference between the JavaScript's value (js, as parsed) and ours (gd, canonical), as "path: js ≠ gd"
static func diff(js, gd, p: String) -> String:
	var tj := typeof(js)
	var tg := typeof(gd)
	if (tj == TYPE_FLOAT or tj == TYPE_INT) and (tg == TYPE_FLOAT or tg == TYPE_INT):
		return "" if float(js) == float(gd) else "%s: %s ≠ %s" % [p, str(js), str(gd)]
	if tj != tg: return "%s: %s ≠ %s" % [p, JSON.stringify(js).left(120), JSON.stringify(gd).left(120)]
	if tj == TYPE_ARRAY:
		if js.size() != gd.size(): return "%s: length %d ≠ %d (%s ≠ %s)" % [p, js.size(), gd.size(), JSON.stringify(js).left(200), JSON.stringify(gd).left(200)]
		for i in js.size():
			var d := diff(js[i], gd[i], "%s[%d]" % [p, i])
			if d != "": return d
		return ""
	if tj == TYPE_DICTIONARY:
		for k in js.keys():
			if not gd.has(k): return "%s.%s: %s ≠ (absent)" % [p, k, JSON.stringify(js[k]).left(120)]
		for k in gd.keys():
			if not js.has(k): return "%s.%s: (absent) ≠ %s" % [p, k, JSON.stringify(gd[k]).left(120)]
		for k in js.keys():
			var d := diff(js[k], gd[k], "%s.%s" % [p, k])
			if d != "": return d
		return ""
	return "" if js == gd else "%s: %s ≠ %s" % [p, str(js), str(gd)]

static func synth(sp: Dictionary, rnd: Callable) -> Dictionary:
	var won: bool = rnd.call() < sp["planet"]["odds"]
	var total: float = sp["att"]["total"]
	var men: float = sp["def"]["men"]
	var att_left := PW._jround(total * ((0.5 + rnd.call() * 0.4) if won else (0.1 + rnd.call() * 0.4)))
	var def_left := PW._jround(men * ((0.1 + rnd.call() * 0.3) if won else (0.5 + rnd.call() * 0.4)))
	var gen_taken: bool = sp["site"]["gen"] and rnd.call() < 0.3
	return { "won": won, "att0": total, "attLeft": att_left, "def0": men, "defLeft": def_left, "genTaken": gen_taken }

static func extras(war: Dictionary) -> Dictionary:
	var pv := []
	for a in war["armies"]:
		for to in PW.reach(war, a): pv.append([a["id"], to, PW.preview(war, a, to)])
	var odds := []
	var sky := []
	for id in war["provs"].keys():
		odds.append(PW.oddsAt(war, id)); sky.append(PW.skyToll(war, id))
	return { "pv": pv, "odds": odds, "cityAtt": PW.cityShields(war, "att"), "cityDef": PW.cityShields(war, "def"),
		"gens": [PW.gensUp(war, "att"), PW.gensUp(war, "def"), PW.gensHeld(war, "att"), PW.gensHeld(war, "def")],
		"cmdrs": [PW.cmdrsOf(war, "att"), PW.cmdrsOf(war, "def")], "sky": sky, "orbitBy": PW.orbitBy(war) }

func _init() -> void:
	var dump := _arg("dump", "/tmp/parity.jsonl")
	var report := _arg("report", "")
	var lines := FileAccess.get_file_as_string(dump).split("\n", false)
	if lines.is_empty():
		printerr("no dump at ", dump); quit(2); return
	var t0 := Time.get_ticks_msec()
	var raw_head = JSON.parse_string(lines[0])["head"]
	var head: Dictionary = dec(raw_head)
	var out := []
	var head_ok := true
	# the province map (96 × 48)
	var d := diff(raw_head["provMap"], PW.provMap("mercury", 96, 48).hex_encode(), "provMap")
	if d != "": head_ok = false; out.append("head " + d)
	# the tuning tables, as the JavaScript has them
	var mine_tables := { "TUNE": PW.TUNE, "HOLD": PW.HOLD, "WALL": PW.WALL, "LEGION": PW.LEGION, "LANDING": PW.LANDING, "FIT": PW.FIT, "SHIELD": PW.SHIELD, "STAND": PW.STAND, "LEVY": PW.LEVY,
		"FORECAST": PW.FORECAST, "FIELD_SCALE": PW.FIELD_SCALE, "CMDR_T": PW.CMDR_T, "AI_PLANET": PW.AI_PLANET, "MAPS": PW.MAPS }
	d = diff(raw_head["tables"], enc(mine_tables), "tables")
	if d != "": head_ok = false; out.append("head " + d)
	# every decimal literal in planet_war.gd: the value GDScript's parser gives its text, against JavaScript's
	var lit_src := "extends RefCounted\nstatic func values() -> Array:\n\treturn [" + ", ".join(raw_head["literals"].keys()) + "]\n"
	var lit_script := GDScript.new()
	lit_script.source_code = lit_src
	lit_script.reload()
	var lit_vals: Array = lit_script.values()
	var lit_bad := []
	var lit_keys: Array = raw_head["literals"].keys()
	for li in lit_keys.size():
		if diff(raw_head["literals"][lit_keys[li]], enc(lit_vals[li]), "") != "": lit_bad.append(lit_keys[li])
	if not lit_bad.is_empty(): head_ok = false; out.append("head literals parsed differently from JavaScript: " + ", ".join(lit_bad))
	out.append("head: %d decimal literals in planet_war.gd checked" % lit_keys.size())
	# the legate's plan and its forecast, for each variant: computed here, in the same order as the JavaScript
	var plans := []
	for vi in head["variants"].size():
		var spec: Dictionary = head["variants"][vi]["spec"]
		var plan := PW.suggestPlan(spec)
		plans.append(plan)
		d = diff(raw_head["plans"][vi], enc(plan), "plans[%d]" % vi)
		if d != "": head_ok = false; out.append("head " + d)
		d = diff(raw_head["forecasts"][vi], enc(PW.forecast(spec, plan, 50)), "forecasts[%d]" % vi)
		if d != "": head_ok = false; out.append("head " + d)
	var t_head := Time.get_ticks_msec() - t0
	var same := 0
	var wars := 0
	var weeks_n := 0
	var per_variant := {}
	for li in range(1, lines.size()):
		var row = JSON.parse_string(lines[li])
		var s := int(row["s"])
		var vi := int(row["v"])
		var v: Dictionary = head["variants"][vi]
		var js_weeks: Array = row["weeks"]
		wars += 1
		PW.math_random = PW.lcg(s * 104729 + 7)
		var rnd := PW.lcg(s * 7919 + 13)
		var war: Dictionary = PW.newWar(v["spec"])
		var plan := []
		for i in plans[vi].size():
			var x: Dictionary = plans[vi][i].duplicate()
			if v.has("cmdrs") and i == 0:
				x["cmdrs"] = v["cmdrs"]; x["gens"] = v["gens"]
			plan.append(x)
		var att := PW.standIn
		var def := (func(w, sd): return PW.aiPlanet(w, sd, { "defend": true })) if v["ai"] == "aidef" else PW.standIn
		var ai := { "att": att, "def": def }
		var fought := func() -> Array:
			var specs := []
			for b in war["pending"].duplicate():
				var sp := PW.battleSpec(war, b["prov"])
				specs.append(sp)
				PW.settle(war, b["prov"], synth(sp, rnd))
			return specs
		var mine_weeks := []
		var log_n := [0]
		var snap := func(extra: Dictionary) -> void:
			var rest := war.duplicate()
			rest.erase("log")
			var e := { "war": rest, "log": war["log"].slice(log_n[0]) }
			e.merge(extra)
			mine_weeks.append(enc(e))
			log_n[0] = war["log"].size()
		var landed := PW.land(war, plan, rnd, { "defer": v["mode"] == "fought" })
		var specs0: Array = fought.call() if v["mode"] == "fought" else []
		PW.weekEnd(war)
		var extra0 := { "landed": landed, "specs": specs0, "x": extras(war) }
		if vi == 2:
			extra0["fw"] = PW.forecastWar(war, null, 8)
			var first_att = null
			for a in war["armies"]:
				if a["side"] == "att": first_att = a; break
			extra0["assign"] = PW.assign(war, "a2", first_att["id"] if first_att != null else -1.0)
		snap.call(extra0)
		while not PW._t(war["over"]) and war["week"] < 40.0:
			var orbit := true
			if v.get("weather", false):
				var wk := int(war["week"])
				orbit = wk % 3 != 1
				war["dark"] = { "def": wk % 4 == 2 }
				if wk == 5: war["orbitBy"] = null
				if wk == 7: war.erase("orbitBy")
			var specs := []
			if v["mode"] == "tick": PW.weekTick(war, { "ai": ai, "rnd": rnd, "orbit": orbit })
			else:
				PW.weekMoves(war, { "ai": ai, "orbit": orbit })
				specs = fought.call()
				PW.weekEnd(war)
			snap.call({ "specs": specs, "x": extras(war) })
		weeks_n += js_weeks.size()
		var first := ""
		if js_weeks.size() != mine_weeks.size():
			first = "weeks: %d ≠ %d" % [js_weeks.size(), mine_weeks.size()]
		for w in mini(js_weeks.size(), mine_weeks.size()):
			var dd := diff(js_weeks[w], mine_weeks[w], "week[%d]" % w)
			if dd != "":
				first = dd; break
		var pvk: String = v["name"]
		if not per_variant.has(pvk): per_variant[pvk] = [0, 0]
		per_variant[pvk][1] += 1
		if first == "":
			same += 1; per_variant[pvk][0] += 1
		else: out.append("seed %d (%s): %s" % [s, v["name"], first])
	var secs := (Time.get_ticks_msec() - t0) / 1000.0
	var lines_out := []
	lines_out.append("GD1 parity: %d of %d wars identical, week by week (%d weeks compared); head (plans, forecasts, province map) %s" % [same, wars, weeks_n, "identical" if head_ok else "DIFFERS"])
	for k in per_variant.keys(): lines_out.append("  %-28s %d of %d" % [k, per_variant[k][0], per_variant[k][1]])
	lines_out.append("Godot %s, %.1f s (head %.1f s)" % [Engine.get_version_info()["string"], secs, t_head / 1000.0])
	for l in out: lines_out.append("  " + l)
	var text := "\n".join(lines_out)
	print(text)
	if report != "":
		var f := FileAccess.open(report, FileAccess.WRITE)
		f.store_string(text + "\n")
	quit(0 if same == wars and head_ok else 1)
