// Iron Rain (GD1): a city shield's disc on the planet globe, ported from shieldfx.js shieldMat('globe') (S-GFX,
// claude/shields.md): a spherical cap round +Y in its own space, a faint hexagonal lattice in the owner's colour with
// hairline edges about two pixels wide, a bright rim, and a slow brightness wave.
shader_type spatial;
render_mode unshaded, blend_mix, depth_draw_never, cull_disabled;

uniform vec3 col = vec3(0.55, 0.85, 1.0); // linear
uniform float on = 1.0;
uniform float t = 0.0;
uniform float r = 0.0659;   // the cap's radius in its own plane: sin(radDeg) × lift
uniform float cells = 13.0;

varying vec3 oP;
varying vec3 wP;

void vertex() {
	oP = VERTEX;
	wP = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}

// distance to the nearest cell edge on a pointy-top hexagonal grid of unit spacing (0 at a centre, .5 at an edge)
float hexD(vec2 p) {
	vec2 s = vec2(1.0, 1.7320508), h = s * 0.5;
	vec2 a = p - s * floor(p / s) - h, b = p - h - s * floor((p - h) / s) - h;
	vec2 g = length(b) < length(a) ? b : a, q = abs(g);
	return max(dot(q, vec2(0.5, 0.8660254)), q.x);
}

void fragment() {
	vec2 q = oP.xz;
	float rr = length(q) / r;
	vec2 p2 = q / r * (cells * 0.5) + vec2(t * 0.02, 0.0);
	float rim = smoothstep(0.8, 0.96, rr) * smoothstep(1.03, 0.98, rr);
	float d = hexD(p2), fw = max(fwidth(d), 1e-5);
	float edge = smoothstep(0.5 - fw * 2.2, 0.5 - fw * 0.6, d), cellK = smoothstep(0.5, 0.1, d) * 0.12;
	float fres = 1.0 - abs(dot(NORMAL, normalize(VERTEX))), graze = fres * fres * fres;
	float wave = (sin(wP.x * 0.0012 + wP.z * 0.0007 - t * 1.6) * 0.5 + 0.5) * 0.35 + 0.65;
	float a = (0.08 + edge * 0.5 + cellK * 0.4 + rim * 1.1) * (wave * 0.6 + 0.4);
	ALBEDO = mix(col, vec3(1.0), edge * 0.5 + graze * 0.3);
	ALPHA = clamp(a, 0.0, 1.0) * on;
}
