// Iron Rain (GD1, the Godot trial): the planet-war globe, ported from render.js planetMat with o.prov (P2,
// claude/graphics-upgrade.md): painted day map with relief from the height map, fine detail below a texel, sunlight with
// the air's rim, haze and sunset band, the sea's glint, the city lights coming on at the terminator; then the province
// overlay: the nearest seat on the sphere per pixel (provMap's rule), an anti-aliased gold hairline of constant screen
// width, owner tints, hover and selection.
// Space conventions are three.js's, so the numbers carry over: the mesh is a unit sphere whose object-space direction
// for (lat, lon) is seatDir's (-cos φ cos λ, sin λ, sin φ cos λ) with φ = lon + 180°, and the node is turned −π/2 about Y.
shader_type spatial;
render_mode unshaded, cull_back, depth_draw_opaque;

uniform sampler2D day_map : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D night_map : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D height_map : filter_linear_mipmap, repeat_enable;
uniform float has_night = 1.0;
uniform float has_height = 1.0;
uniform vec2 texel = vec2(0.00048828125, 0.0009765625);
uniform float bump_k = 1.0;
uniform float air = 1.0;
uniform vec3 atmo = vec3(0.402, 0.578, 0.871); // Mercury's air, (170, 200, 240) in linear
uniform vec3 sun_pos = vec3(3.0, 1.2, 4.0);    // world space

const int PROV_MAX = 32;
uniform vec3 seats[32];
uniform int n_prov = 0;
uniform vec4 owners[32]; // rgb (linear) and, in w, whether anyone owns it
uniform int hover = -1;
uniform int sel = -1;
uniform float ovl = 1.0;
uniform float line_w = 1.1;

varying vec3 vP;   // object-space position (positionGeometry)
varying vec3 vN;   // world normal
varying vec3 vT;   // world tangent, east
varying vec3 wP;   // world position

void vertex() {
	vP = VERTEX;
	vN = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
	vec3 n = NORMAL, t = vec3(n.z, 0.0, -n.x);
	vT = normalize((MODEL_MATRIX * vec4(length(t) > 1e-4 ? t : vec3(0.0, 0.0, 1.0), 0.0)).xyz);
	wP = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}

// the worlds' noise (render.js h3 / n3b / n3): a value-noise lattice hashed in place, looked up twice on rotated lattices
float h3(vec3 p0) { vec3 p = fract(p0 * 0.3183099 + 0.1) * 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float n3b(vec3 x) {
	vec3 i = floor(x), f0 = fract(x), f = f0 * f0 * (3.0 - 2.0 * f0);
	return mix(mix(mix(h3(i), h3(i + vec3(1, 0, 0)), f.x), mix(h3(i + vec3(0, 1, 0)), h3(i + vec3(1, 1, 0)), f.x), f.y),
		mix(mix(h3(i + vec3(0, 0, 1)), h3(i + vec3(1, 0, 1)), f.x), mix(h3(i + vec3(0, 1, 1)), h3(i + vec3(1, 1, 1)), f.x), f.y), f.z) * 2.0 - 1.0;
}
float n3(vec3 x) {
	vec3 rx = vec3(dot(x, vec3(0.788, 0.576, -0.152)), dot(x, vec3(-0.372, 0.668, 0.644)), dot(x, vec3(0.489, -0.471, 0.750)));
	return (n3b(x) + n3b(rx * 1.13 + 11.7)) * 0.7;
}
float lum(vec3 c) { return dot(c, vec3(0.3, 0.55, 0.15)); }
// three.js TSL hash (PCG): a float seed to [0, 1)
float tslhash(float seed) {
	uint state = uint(seed) * 747796405u + 2891336453u;
	uint word = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u;
	return float((word >> 22u) ^ word) * (1.0 / 4294967296.0);
}

void fragment() {
	vec3 N0 = normalize(vN);
	vec3 T = normalize(vT - N0 * dot(vT, N0));
	vec3 B = cross(N0, T);
	vec3 L = normalize(sun_pos - wP);
	vec3 V = normalize(CAMERA_POSITION_WORLD - wP);
	vec2 tx = texel;
	// the map's uv as SphereGeometry lays it (u = φ / 2π; v from the north here, as the PNG rows run), with derivatives
	// taken from a copy of u that does not wrap, so the seam does not drop to the smallest mip
	vec3 Pn = normalize(vP);
	float phi = atan(Pn.z, -Pn.x);
	float u = phi / 6.2831853 + (phi < 0.0 ? 1.0 : 0.0), u2 = phi / 6.2831853 + 0.5;
	float v = acos(clamp(Pn.y, -1.0, 1.0)) / 3.14159265;
	vec2 g = vec2(u, v), g2 = vec2(u2, v);
	vec2 dX = abs(dFdx(u)) < abs(dFdx(u2)) ? dFdx(g) : dFdx(g2), dY = abs(dFdy(u)) < abs(dFdy(u2)) ? dFdy(g) : dFdy(g2);
	// below a texel, warp the lookup with fine noise: coasts go ragged instead of stair-stepping
	float fw = length(fwidth(vP)), wz = 1.0 - smoothstep(0.3, 1.0, fw * 1400.0), w2 = 0.5 * (1.0 - smoothstep(0.25, 0.5, fw * 2800.0));
	vec2 uvw = g + tx * 1.6 * wz * vec2(n3(vP * 1400.0) + w2 * n3(vP * 2800.0 + 2.0), -(n3(vP * 1400.0 + 5.0) + w2 * n3(vP * 2800.0 + 7.0)));
	vec4 t = textureGrad(day_map, uvw, dX, dY);
	vec3 base = t.rgb;
	float land = 1.0 - t.a;
	// relief from the painted elevation map (the north offsets are negative here: v runs from the north)
	float h0 = textureGrad(height_map, uvw - vec2(tx.x * 0.5, -tx.y * 0.5), dX, dY).r;
	float hu = textureGrad(height_map, uvw + vec2(tx.x * 1.5, tx.y * 0.5), dX, dY).r;
	float hv = textureGrad(height_map, uvw + vec2(-tx.x * 0.5, -tx.y * 1.5), dX, dY).r;
	float rk = has_height > 0.5 ? 0.024 / (tx.x * 6.2832) : land * 2.2;
	vec3 N = normalize(N0 - rk * bump_k * 1.5 * (T * (hu - h0) + B * (hv - h0)));
	// fine detail below the map's own resolution, fading in only where a texel covers more than a few pixels
	float det = 0.0;
	for (int k = 0; k < 4; k++) {
		float f = 96.0 * pow(4.0, float(k)), a = 1.0 - smoothstep(0.07, 0.25, fw * f);
		det += n3(vP * f + float(k) * 7.31) * a * (0.5 / (1.0 + float(k) * 0.6));
	}
	base *= 1.0 + det * 0.62 * (land * 0.75 + 0.25);
	base = mix(base, vec3(dot(base, vec3(0.3, 0.59, 0.11))), clamp(det, 0.0, 1.0) * 0.25 * land);
	{
		float dn = n3(vP * 900.0), dd = 1.0 - smoothstep(0.06, 0.22, fw * 900.0), dn2 = n3(vP * 3200.0 + 1.7), dd2 = 1.0 - smoothstep(0.06, 0.22, fw * 3200.0);
		N = normalize(N + land * bump_k * (dd * 0.34 * (T * n3(vP * 900.0 + 3.1) + B * dn) + dd2 * 0.22 * (T * n3(vP * 3200.0 + 5.3) + B * dn2)));
	}
	float nl = dot(N, L), nl0 = dot(N0, L), dayk = smoothstep(-0.12, 0.22, nl0), mu = max(dot(N0, V), 0.0);
	float sh = 1.0;
	float fr = pow(1.0 - mu, 2.6);
	float diff = max(nl, 0.0) * 0.97;
	vec3 col = base * (diff * sh + 0.03 + air * 0.03 * lum(atmo));
	// air: the blue of the sky seen from above, strongest at the limb, reddening toward the terminator
	vec3 rim = mix(atmo, vec3(1.0, 0.5, 0.22), (1.0 - smoothstep(-0.05, 0.3, nl0)) * 0.75);
	col = mix(col, rim * (smoothstep(-0.2, 0.5, nl0) * 0.75 + 0.25), fr * air * 0.6 * smoothstep(-0.3, 0.3, nl0)) + rim * fr * fr * 0.3 * smoothstep(-0.25, 0.5, nl0);
	if (air > 0.5) {
		col = mix(col, atmo * dayk * 0.9, pow(1.0 - mu, 1.6) * 0.1); // aerial haze across the disc
		col += vec3(1.0, 0.42, 0.16) * base * smoothstep(-0.08, 0.02, nl0) * (1.0 - smoothstep(0.02, 0.2, nl0)) * 0.4; // sunset band
	}
	vec3 H = normalize(L + V);
	col += vec3(1.0, 0.93, 0.8) * pow(max(dot(N, H), 0.0), 420.0) * t.a * smoothstep(0.0, 0.15, nl0) * 0.7 * sh;
	col += vec3(1.0, 0.9, 0.75) * pow(max(dot(N0, H), 0.0), 60.0) * t.a * smoothstep(0.0, 0.15, nl0) * 0.035 * sh;
	col += vec3(1.0, 0.95, 0.85) * pow(max(dot(N0, H), 0.0), 14.0) * t.a * fr * smoothstep(0.0, 0.2, nl0) * 0.25 * sh;
	// the city lights come on as the terminator sweeps over them, each district at its own moment
	vec3 nt = textureGrad(night_map, uvw, dX, dY).rgb;
	vec2 cell = floor(uvw * 260.0);
	float dh = tslhash(cell.x * 3.1 + cell.y * 91.7) * 0.12, lit = smoothstep(0.1 + dh, -0.06 + dh, nl0);
	float dusk = smoothstep(-0.12, 0.08, nl0);
	nt = mix(nt, nt * vec3(1.15, 0.78, 0.5), dusk * 0.8);
	col += nt * lit * 1.9 * (1.0 - (1.0 - sh) * 0.6) * has_night;
	col += nt * 0.5 * lit * pow(1.0 - mu, 1.5) * has_night;
	// the planet-war map: the nearest seat and the next, per pixel
	{
		vec3 P = Pn;
		float best = -2.0, second = -2.0, id = -1.0, id2 = -1.0;
		for (int k = 0; k < PROV_MAX; k++) {
			float dk = dot(P, seats[k]) + (step(float(k) + 0.5, float(n_prov)) - 1.0) * 9.0;
			float better = step(best, dk);
			// P2 (render.js) keeps id2 only when the nearest seat changes, so a seat that becomes the second-nearest
			// later in the loop is missed (and Tyche, seat 0, borders white with nothing selected); tracked here
			float isSecond = (1.0 - better) * step(second, dk);
			id2 = mix(mix(id2, float(k), isSecond), id, better);
			second = mix(max(second, dk), best, better);
			id = mix(id, float(k), better);
			best = max(best, dk);
		}
		// the line's width from the smooth field P·(seat₁ − seat₂), whose screen derivative is even along the border; P2 takes
		// fwidth of the margin itself, which has a kink on the border, so each 2×2 pixel block sees a different width (dashes)
		vec3 ds = seats[clamp(int(id), 0, PROV_MAX - 1)] - seats[clamp(int(id2), 0, PROV_MAX - 1)];
		float landK = step(t.a, 0.5) * ovl, m = best - second, fwm = max(abs(dot(dFdx(P), ds)) + abs(dot(dFdy(P), ds)), 1e-6) * line_w;
		vec4 own = owners[clamp(int(id), 0, PROV_MAX - 1)];
		float isSel = step(abs(id - float(sel)), 0.5), isHov = step(abs(id - float(hover)), 0.5), edgeSel = max(isSel, step(abs(id2 - float(sel)), 0.5));
		vec3 tint = mix(col, col * 0.5 + own.rgb * (lum(col) * 1.2 + 0.22), own.w * 0.3);
		col = mix(col, tint, landK);
		col += (col * 0.18 + 0.03) * isHov * landK;
		float line = 1.0 - smoothstep(fwm * (0.6 + edgeSel * 0.5), fwm * (1.6 + edgeSel * 0.8), m);
		vec3 lineC = mix(vec3(0.95, 0.86, 0.62), vec3(1.0), edgeSel);
		col = mix(col, lineC * (0.75 + dayk * 0.45), line * (0.55 + edgeSel * 0.45) * landK);
		col += vec3(1.0, 0.97, 0.9) * (1.0 - smoothstep(0.0, fwm * 9.0, m)) * isSel * 0.2 * landK;
	}
	ALBEDO = col;
}
