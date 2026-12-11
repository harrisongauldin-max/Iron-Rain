# GD1: godot/rules/jsmath.gd against V8 (vectors from godot/tests/jsmath_vectors.mjs); also how often GDScript's own
# exp/log/pow (the C library) differ, which is why jsmath.gd exists.
#   godot --headless --path godot -s res://tests/jsmath.gd -- --vectors /tmp/jsmath.txt
# Exit code: 0 when jsmath.gd matches V8 on every vector.
extends SceneTree
const JM = preload("res://rules/jsmath.gd")
func _init() -> void:
	var a := OS.get_cmdline_user_args()
	var path: String = a[a.find("--vectors") + 1] if a.has("--vectors") else "/tmp/jsmath.txt"
	var bad := [0, 0, 0]
	var libc := [0, 0, 0]
	var n := 0
	var shown := 0
	for l in FileAccess.get_file_as_string(path).split("\n", false):
		var p := l.split(" ")
		var f := func(i): return p[i].hex_decode().decode_double(0)
		n += 1
		var got = [JM.jexp(f.call(0)), JM.jlog(f.call(2)), JM.jpow(f.call(4), f.call(5))]
		var want = [f.call(1), f.call(3), f.call(6)]
		var c = [exp(f.call(0)), log(f.call(2)), pow(f.call(4), f.call(5))]
		for k in 3:
			if not (got[k] == want[k] or (is_nan(got[k]) and is_nan(want[k]))):
				bad[k] += 1
				if shown < 5: shown += 1; print("  differs: ", ["exp", "log", "pow"][k], " ", l)
			if not (c[k] == want[k] or (is_nan(c[k]) and is_nan(want[k]))): libc[k] += 1
	print("jsmath: %d vectors; jsmath.gd differs from V8 on exp %d, log %d, pow %d; GDScript's own exp/log/pow differ on %d, %d, %d" % [n, bad[0], bad[1], bad[2], libc[0], libc[1], libc[2]])
	quit(0 if bad == [0, 0, 0] and n > 0 else 1)
