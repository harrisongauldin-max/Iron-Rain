# Iron Rain (GD1, the Godot trial): Mercury's planet-war globe in Godot, the counterpart of tests/planetmap.html.
# The painted maps come from the game's own painter (godot/tools/export_maps.mjs); the shader ports render.js's planet
# material with P2's province overlay; the city shields are S-GFX's discs. The scene matches the test page: the same
# owners, the same sun, the same discs, the same camera, so the two can be compared shot for shot.
#   drag to orbit · wheel to zoom · hover a province · click to select · O overlay · S shields · W hairline width
#   1–3 give the selected province to the Republic / Society / Rim, 0 to no one · T tone mapping (none / ACES, as in the
#   game's planet map) · H help
# Screenshots (godot/tools/shots.sh): -- --shot out.png --view dist,lat,lon [--sel i] [--hover i] [--noshields] [--aces]
extends Node3D

const PW = preload("res://rules/planet_war.gd")
const WORLD := "mercury"
const PROV_MAX := 32
# the factions' main colours (js/data.js FACTIONS[f].col.main)
const FACTION_COL := { "rising": "#ff4b3e", "core": "#f2c14e", "rim": "#5fc7d6" }
const FACTION_NAME := { "rising": "Republic", "core": "Society", "rim": "Rim" }
# who holds what in the test page: the Society the capital and the north, the Republic the south and the Waste, the Rim Keryx
var own := { "tyche": "core", "highlands": "core", "heliopolis": "rising", "ladon": "rising", "jungles": "rising", "keryx": "rim" }
const SUN := Vector3(3.0, 1.2, 4.0)
const SHIELD_BLUE := Color(0.55, 0.85, 1.0)
const LIFT := 1.006
var RAD_DEG := 160.0 / (2440.0 * PI / 180.0) # a city shield's 160 km on Mercury, in degrees of arc

var cam: Camera3D
var globe: MeshInstance3D
var mat: ShaderMaterial
var env: Environment
var shields := [] # [{ mesh, mat, prov }]
var provs: Array
var seats := PackedVector3Array()
var day_img: Image
var hud: Label
var tip: Label
var dist := 2.6
var lat := 10.0
var lon := 0.0
var drag = null
var hov := -1
var sel := -1
var ovl := true
var sh_on := true
var lw := 1.1
var aces := false
var shot := ""
var shot_frames := 0
var t0 := 0.0

static func seat_dir(la_deg: float, lo_deg: float) -> Vector3:
	var la := deg_to_rad(la_deg)
	var ph := deg_to_rad(lo_deg + 180.0)
	return Vector3(-cos(ph) * cos(la), sin(la), sin(ph) * cos(la))

static func lin(hex: String) -> Color:
	return Color.html(hex).srgb_to_linear()

static func shield_color(f: String) -> Color: # shieldfx.js shieldColor: shield blue, pulled toward the owner's colour
	return SHIELD_BLUE.lerp(lin(FACTION_COL.get(f, FACTION_COL["core"])), 0.42)

func _ready() -> void:
	var args := OS.get_cmdline_user_args()
	var arg := func(k: String, d: String) -> String:
		var i := args.find("--" + k)
		return args[i + 1] if i >= 0 and i + 1 < args.size() else d
	provs = PW.MAPS[WORLD]["provs"]
	for p in provs: seats.append(seat_dir(p["lat"], p["lon"]))
	# the scene: a dark sky, the camera, the globe
	var we := WorldEnvironment.new()
	env = Environment.new()
	env.background_mode = Environment.BG_COLOR
	env.background_color = Color.html("#05060a")
	env.tonemap_mode = Environment.TONE_MAPPER_LINEAR
	we.environment = env
	add_child(we)
	cam = Camera3D.new()
	cam.fov = 32.0
	cam.near = 0.01
	cam.far = 100.0
	add_child(cam)
	globe = MeshInstance3D.new()
	var sm := SphereMesh.new()
	sm.radius = 1.0; sm.height = 2.0; sm.radial_segments = 192; sm.rings = 96
	globe.mesh = sm
	mat = ShaderMaterial.new()
	mat.shader = load("res://globe/planet_map.gdshader")
	var day: Texture2D = load("res://globe/maps/%s_day.png" % WORLD)
	mat.set_shader_parameter("day_map", day)
	mat.set_shader_parameter("night_map", load("res://globe/maps/%s_night.png" % WORLD))
	mat.set_shader_parameter("height_map", load("res://globe/maps/%s_height.png" % WORLD))
	mat.set_shader_parameter("texel", Vector2(1.0 / day.get_width(), 1.0 / day.get_height()))
	mat.set_shader_parameter("atmo", Vector3(170, 200, 240) / 255.0) # set as linear below
	var a := Color8(170, 200, 240).srgb_to_linear()
	mat.set_shader_parameter("atmo", Vector3(a.r, a.g, a.b))
	mat.set_shader_parameter("sun_pos", SUN)
	var seat_arr := PackedVector3Array()
	for i in PROV_MAX: seat_arr.append(seats[i] if i < seats.size() else Vector3.UP)
	mat.set_shader_parameter("seats", seat_arr)
	mat.set_shader_parameter("n_prov", seats.size())
	globe.material_override = mat
	globe.rotation.y = -PI / 2.0 # lon 0 toward the camera, as the test page turns its globe
	add_child(globe)
	day_img = day.get_image()
	if day_img.is_compressed(): day_img.decompress()
	_sync_owners()
	# the city shields: a disc over each capital, city and port, in its holder's colours
	for i in provs.size():
		var p: Dictionary = provs[i]
		if not (p["kind"] in ["capital", "city", "port"]): continue
		var m := MeshInstance3D.new()
		m.mesh = _cap_mesh(LIFT, RAD_DEG)
		var smat := ShaderMaterial.new()
		smat.shader = load("res://globe/shield_disc.gdshader")
		smat.set_shader_parameter("r", sin(deg_to_rad(RAD_DEG)) * LIFT)
		smat.set_shader_parameter("cells", 13.0)
		var c := shield_color(own.get(p["id"], "core"))
		smat.set_shader_parameter("col", Vector3(c.r, c.g, c.b))
		smat.render_priority = 5
		m.material_override = smat
		m.basis = Basis(Quaternion(Vector3.UP, seats[i]))
		globe.add_child(m)
		shields.append({ "mesh": m, "mat": smat, "prov": i })
	# the interface
	hud = Label.new()
	hud.position = Vector2(10, 8)
	hud.add_theme_font_size_override("font_size", 13)
	var bg := StyleBoxFlat.new(); bg.bg_color = Color(0, 0, 0, 0.5); bg.content_margin_left = 10; bg.content_margin_right = 10; bg.content_margin_top = 6; bg.content_margin_bottom = 6
	hud.add_theme_stylebox_override("normal", bg)
	tip = Label.new()
	tip.visible = false
	tip.add_theme_stylebox_override("normal", bg)
	var ui := CanvasLayer.new()
	ui.add_child(hud); ui.add_child(tip)
	add_child(ui)
	# a screenshot run
	shot = arg.call("shot", "")
	var view: String = arg.call("view", "")
	if view != "":
		var v := view.split(",")
		dist = float(v[0]); lat = float(v[1]); lon = float(v[2])
	sel = int(arg.call("sel", "-1")); hov = int(arg.call("hover", "-1"))
	mat.set_shader_parameter("sel", sel); mat.set_shader_parameter("hover", hov)
	if args.has("--noshields"): _set_shields(false)
	if args.has("--aces"): _set_aces(true)
	if args.has("--nohud"): hud.visible = false
	t0 = Time.get_ticks_msec() / 1000.0
	_place()

# a spherical cap round +Y, as THREE.SphereGeometry(lift, 64, 12, 0, 2π, 0, radDeg) builds it
func _cap_mesh(radius: float, rad_deg: float) -> ArrayMesh:
	var ws := 64
	var hs := 12
	var verts := PackedVector3Array()
	var norms := PackedVector3Array()
	var idx := PackedInt32Array()
	for iy in hs + 1:
		var th := float(iy) / hs * deg_to_rad(rad_deg)
		for ix in ws + 1:
			var ph := float(ix) / ws * TAU
			var v := Vector3(-radius * cos(ph) * sin(th), radius * cos(th), radius * sin(ph) * sin(th))
			verts.append(v); norms.append(v.normalized())
	for iy in hs:
		for ix in ws:
			var a := iy * (ws + 1) + ix + 1
			var b := iy * (ws + 1) + ix
			var c := (iy + 1) * (ws + 1) + ix
			var d := (iy + 1) * (ws + 1) + ix + 1
			if iy != 0: idx.append_array([a, b, d])
			idx.append_array([b, c, d])
	var arr := []
	arr.resize(Mesh.ARRAY_MAX)
	arr[Mesh.ARRAY_VERTEX] = verts; arr[Mesh.ARRAY_NORMAL] = norms; arr[Mesh.ARRAY_INDEX] = idx
	var m := ArrayMesh.new()
	m.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arr)
	return m

func _sync_owners() -> void:
	var o := PackedVector4Array()
	for i in PROV_MAX:
		var f = own.get(provs[i]["id"]) if i < provs.size() else null
		if f == null: o.append(Vector4.ZERO)
		else:
			var c := lin(FACTION_COL[f])
			o.append(Vector4(c.r, c.g, c.b, 1.0))
	mat.set_shader_parameter("owners", o)

func _set_shields(on: bool) -> void:
	sh_on = on
	for s in shields:
		s["mat"].set_shader_parameter("on", 1.0 if on else 0.0)
		s["mesh"].visible = on

func _set_aces(on: bool) -> void:
	aces = on
	env.tonemap_mode = Environment.TONE_MAPPER_ACES if on else Environment.TONE_MAPPER_LINEAR

func _place() -> void:
	var la := deg_to_rad(lat)
	var lo := deg_to_rad(lon)
	cam.position = Vector3(cos(la) * sin(lo), sin(la), cos(la) * cos(lo)) * dist
	cam.look_at(Vector3.ZERO, Vector3.UP)

# the province under a screen point: the ray meets the globe, and the nearest seat wins (provMap's rule), on land only
func _prov_at(pos: Vector2) -> int:
	var o := cam.project_ray_origin(pos)
	var d := cam.project_ray_normal(pos)
	var b := o.dot(d)
	var c := o.dot(o) - 1.0
	var disc := b * b - c
	if disc < 0.0: return -1
	var hit := o + d * (-b - sqrt(disc))
	var p := globe.to_local(hit).normalized()
	var phi := atan2(p.z, -p.x)
	var u := phi / TAU + (1.0 if phi < 0.0 else 0.0)
	var v := acos(clampf(p.y, -1.0, 1.0)) / PI
	var px := clampi(int(u * day_img.get_width()), 0, day_img.get_width() - 1)
	var py := clampi(int(v * day_img.get_height()), 0, day_img.get_height() - 1)
	if day_img.get_pixel(px, py).a >= 0.5: return -1 # the sea
	var best := -1
	var bd := -2.0
	for k in seats.size():
		var dk := p.dot(seats[k])
		if dk > bd: bd = dk; best = k
	return best

func _unhandled_input(e: InputEvent) -> void:
	if e is InputEventMouseButton:
		if e.button_index == MOUSE_BUTTON_LEFT:
			if e.pressed: drag = { "x": e.position.x, "y": e.position.y, "lat": lat, "lon": lon, "moved": false }
			else:
				if drag != null and not drag["moved"]:
					sel = _prov_at(e.position); mat.set_shader_parameter("sel", sel)
				drag = null
		elif e.pressed and e.button_index == MOUSE_BUTTON_WHEEL_UP: dist = clampf(dist * 0.91, 1.25, 8.0)
		elif e.pressed and e.button_index == MOUSE_BUTTON_WHEEL_DOWN: dist = clampf(dist * 1.1, 1.25, 8.0)
	elif e is InputEventMouseMotion:
		if drag != null:
			var dx: float = e.position.x - drag["x"]
			var dy: float = e.position.y - drag["y"]
			if absf(dx) + absf(dy) > 3.0: drag["moved"] = true
			lon = drag["lon"] - dx * 0.25 * dist / 2.6
			lat = clampf(drag["lat"] + dy * 0.25 * dist / 2.6, -85.0, 85.0)
		else:
			var id := _prov_at(e.position)
			if id != hov:
				hov = id; mat.set_shader_parameter("hover", hov)
			if id >= 0:
				var f = own.get(provs[id]["id"])
				tip.text = provs[id]["name"] + ((" · " + FACTION_NAME[f]) if f != null else "")
				tip.position = e.position + Vector2(14, 10)
				tip.visible = true
			else: tip.visible = false
	elif e is InputEventKey and e.pressed and not e.echo:
		match e.keycode:
			KEY_O:
				ovl = not ovl; mat.set_shader_parameter("ovl", 1.0 if ovl else 0.0)
			KEY_S: _set_shields(not sh_on)
			KEY_W:
				lw = 1.1 if lw > 1.5 else lw + 0.4; mat.set_shader_parameter("line_w", lw)
			KEY_T: _set_aces(not aces)
			KEY_H: hud.visible = not hud.visible
			KEY_0, KEY_1, KEY_2, KEY_3:
				if sel >= 0:
					var f = [null, "rising", "core", "rim"][e.keycode - KEY_0]
					if f == null: own.erase(provs[sel]["id"])
					else: own[provs[sel]["id"]] = f
					_sync_owners()
					for s in shields:
						if s["prov"] == sel:
							var c := shield_color(f if f != null else "core")
							s["mat"].set_shader_parameter("col", Vector3(c.r, c.g, c.b))

func _process(_dt: float) -> void:
	_place()
	var t := 0.0 if shot != "" else Time.get_ticks_msec() / 1000.0 - t0
	for s in shields: s["mat"].set_shader_parameter("t", t)
	hud.text = "Planet map globe (Godot %s, %s) — Mercury's painted surface with the province overlay\ndrag to orbit · wheel to zoom · hover · click to select · O overlay · S shields · W hairline · 1–3/0 owner · T tone mapping (%s) · H help\n%d fps · %s" % [
		Engine.get_version_info()["string"], RenderingServer.get_current_rendering_method(), "ACES" if aces else "none", Engine.get_frames_per_second(), RenderingServer.get_video_adapter_name()]
	if shot != "":
		shot_frames += 1
		if shot_frames == 8:
			await RenderingServer.frame_post_draw
			get_viewport().get_texture().get_image().save_png(shot)
			print("saved ", shot)
			get_tree().quit()
