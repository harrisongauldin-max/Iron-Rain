# GD1 speed test, the Godot side: forecast(n = 200) on the legate's plan for Mercury in week 1 (claude/godot-trial.md).
#   godot --headless --path godot -s res://bench/forecast_bench.gd -- [--runs 5]
extends SceneTree
const PW = preload("res://rules/planet_war.gd")
func _init() -> void:
	var a := OS.get_cmdline_user_args()
	var runs := int(a[a.find("--runs") + 1]) if a.has("--runs") else 5
	var spec := { "world": "mercury", "by": "rep", "def": "soc", "troops": 8072.0, "garrison": 5720.0, "fort": 0.0, "gun": 1.0, "shield": 0.0, "barracks": 1.0, "loyalty": 50.0 }
	var plan := PW.suggestPlan(spec)
	var t := []
	var f := {}
	for r in runs:
		var t0 := Time.get_ticks_usec()
		f = PW.forecast(spec, plan, 200)
		t.append((Time.get_ticks_usec() - t0) / 1000.0)
	t.sort()
	var names := []
	for x in plan: names.append("%s %d" % [x["prov"], x["troops"]])
	print(JSON.stringify({ "engine": "godot " + Engine.get_version_info()["string"], "plan": " + ".join(names), "forecast": f, "ms_median": snappedf(t[t.size() >> 1], 0.1), "ms_min": snappedf(t[0], 0.1), "runs": runs }))
	quit()
