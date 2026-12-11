# Math.exp, Math.log and Math.pow (the ** operator) exactly as V8 computes them: V8 uses its own port of fdlibm
# (v8/src/base/ieee754.cc, checked against V8 12.4, Node 22's; pow there differs from fdlibm in one expression), while GDScript's exp/log/pow call the C library, which differs in the last bit for about
# one argument in fifteen (godot/bench/mathcmp.gd). The planet war's odds go through these, so for exact parity with
# the browser the port uses these three. fdlibm: Copyright (C) 1993-2004 Sun Microsystems, Inc. "Permission to use,
# copy, modify, and distribute this software is freely granted, provided that this notice is preserved."
extends RefCounted

# Every constant is written as its two 32-bit words: GDScript does not round long decimal literals correctly
# (6.93147182464599609375e-01, 0x3FE62E43_00000000, parses one ulp low), which fdlibm cannot afford.

static var _bb := PackedByteArray([0, 0, 0, 0, 0, 0, 0, 0])

static func _hi(x: float) -> int: # the high word as a signed int32
	_bb.encode_double(0, x)
	return _bb.decode_s32(4)
static func _lo(x: float) -> int: # the low word, unsigned
	_bb.encode_double(0, x)
	return _bb.decode_u32(0)
static func _words(hi: int, lo: int) -> float:
	_bb.encode_u32(4, hi & 0xFFFFFFFF)
	_bb.encode_u32(0, lo & 0xFFFFFFFF)
	return _bb.decode_double(0)
static func _set_hi(x: float, hi: int) -> float:
	_bb.encode_double(0, x)
	_bb.encode_u32(4, hi & 0xFFFFFFFF)
	return _bb.decode_double(0)
static func _set_lo(x: float, lo: int) -> float:
	_bb.encode_double(0, x)
	_bb.encode_u32(0, lo & 0xFFFFFFFF)
	return _bb.decode_double(0)

static var HUGE := _words(0x7E37E43C, 0x8800759C) # 1.0e+300
static var TINY := _words(0x01A56E1F, 0xC2F8F359) # 1.0e-300

# ---------------------------------------------------------------- exp
static var E_O_THRESHOLD := _words(0x40862E42, 0xFEFA39EF) # 7.09782712893383973096e+02
static var E_U_THRESHOLD := _words(0xC0874910, 0xD52D3051) # -7.45133219101941108420e+02
static var E_LN2HI := [_words(0x3FE62E42, 0xFEE00000), _words(0xBFE62E42, 0xFEE00000)] # [6.93147180369123816490e-01, -6.93147180369123816490e-01]
static var E_LN2LO := [_words(0x3DEA39EF, 0x35793C76), _words(0xBDEA39EF, 0x35793C76)] # [1.90821492927058770002e-10, -1.90821492927058770002e-10]
static var E_HALF := [_words(0x3FE00000, 0x00000000), _words(0xBFE00000, 0x00000000)] # [0.5, -0.5]
static var E_INVLN2 := _words(0x3FF71547, 0x652B82FE) # 1.44269504088896338700e+00
static var P1 := _words(0x3FC55555, 0x5555553E) # 1.66666666666666019037e-01
static var P2 := _words(0xBF66C16C, 0x16BEBD93) # -2.77777777770155933842e-03
static var P3 := _words(0x3F11566A, 0xAF25DE2C) # 6.61375632143793436117e-05
static var P4 := _words(0xBEBBBD41, 0xC5D26BF1) # -1.65339022054652515390e-06
static var P5 := _words(0x3E663769, 0x72BEA4D0) # 4.13813679705723846039e-08
static var E_E := _words(0x4005BF0A, 0x8B145769) # 2.718281828459045
static var TWOM1000 := _words(0x01700000, 0x00000000) # 9.33263618503218878990e-302
static var TWO1023 := _words(0x7FE00000, 0x00000000) # 8.988465674311579539e307

static func jexp(x: float) -> float:
	var hi := 0.0
	var lo := 0.0
	var k := 0
	var hx := _hi(x)
	var xsb := (hx >> 31) & 1
	hx &= 0x7FFFFFFF
	if hx >= 0x40862E42:
		if hx >= 0x7FF00000:
			if ((hx & 0xFFFFF) | _lo(x)) != 0: return x + x
			return x if xsb == 0 else 0.0
		if x > E_O_THRESHOLD: return HUGE * HUGE
		if x < E_U_THRESHOLD: return TWOM1000 * TWOM1000
	if hx > 0x3FD62E42:
		if hx < 0x3FF0A2B2:
			if x == 1.0: return E_E
			hi = x - E_LN2HI[xsb]
			lo = E_LN2LO[xsb]
			k = 1 - xsb - xsb
		else:
			k = int(E_INVLN2 * x + E_HALF[xsb]) # static_cast<int>: truncates toward zero
			var tk := float(k)
			hi = x - tk * E_LN2HI[0]
			lo = tk * E_LN2LO[0]
		x = hi - lo
	elif hx < 0x3E300000:
		if HUGE + x > 1.0: return 1.0 + x
	else:
		k = 0
	var t := x * x
	var twopk: float
	if k >= -1021: twopk = _words(0x3FF00000 + (k << 20), 0)
	else: twopk = _words(0x3FF00000 + ((k + 1000) << 20), 0)
	var c := x - t * (P1 + t * (P2 + t * (P3 + t * (P4 + t * P5))))
	if k == 0: return 1.0 - ((x * c) / (c - 2.0) - x)
	var y := 1.0 - ((lo - (x * c) / (2.0 - c)) - hi)
	if k >= -1021:
		if k == 1024: return y * 2.0 * TWO1023
		return y * twopk
	return y * twopk * TWOM1000

# ---------------------------------------------------------------- log
static var THIRD := _words(0x3FD55555, 0x55555555) # 0.33333333333333333 (fdlibm's thrd)
static var LN2_HI := _words(0x3FE62E42, 0xFEE00000) # 6.93147180369123816490e-01
static var LN2_LO := _words(0x3DEA39EF, 0x35793C76) # 1.90821492927058770002e-10
static var TWO54 := _words(0x43500000, 0x00000000) # 1.80143985094819840000e+16
static var LG1 := _words(0x3FE55555, 0x55555593) # 6.666666666666735130e-01
static var LG2 := _words(0x3FD99999, 0x9997FA04) # 3.999999999940941908e-01
static var LG3 := _words(0x3FD24924, 0x94229359) # 2.857142874366239149e-01
static var LG4 := _words(0x3FCC71C5, 0x1D8E78AF) # 2.222219843214978396e-01
static var LG5 := _words(0x3FC74664, 0x96CB03DE) # 1.818357216161805012e-01
static var LG6 := _words(0x3FC39A09, 0xD078C69F) # 1.531383769920937332e-01
static var LG7 := _words(0x3FC2F112, 0xDF3E5244) # 1.479819860511658591e-01

static func jlog(x: float) -> float:
	var hx := _hi(x)
	var lx := _lo(x)
	var k := 0
	if hx < 0x00100000:
		if ((hx & 0x7FFFFFFF) | lx) == 0: return -INF
		if hx < 0: return NAN
		k -= 54
		x *= TWO54
		hx = _hi(x)
	if hx >= 0x7FF00000: return x + x
	k += (hx >> 20) - 1023
	hx &= 0x000FFFFF
	var i := (hx + 0x95F64) & 0x100000
	x = _set_hi(x, hx | (i ^ 0x3FF00000))
	k += (i >> 20)
	var f := x - 1.0
	var dk: float
	if (0x000FFFFF & (2 + hx)) < 3:
		if f == 0.0:
			if k == 0: return 0.0
			dk = float(k)
			return dk * LN2_HI + dk * LN2_LO
		var R0 := f * f * (0.5 - THIRD * f)
		if k == 0: return f - R0
		dk = float(k)
		return dk * LN2_HI - ((R0 - dk * LN2_LO) - f)
	var s := f / (2.0 + f)
	dk = float(k)
	var z := s * s
	i = hx - 0x6147A
	var w := z * z
	var j := 0x6B851 - hx
	var t1 := w * (LG2 + w * (LG4 + w * LG6))
	var t2 := z * (LG1 + w * (LG3 + w * (LG5 + w * LG7)))
	i |= j
	var R := t2 + t1
	if i > 0:
		var hfsq := 0.5 * f * f
		if k == 0: return f - (hfsq - s * (hfsq + R))
		return dk * LN2_HI - ((hfsq - (s * (hfsq + R) + dk * LN2_LO)) - f)
	if k == 0: return f - s * (f - R)
	return dk * LN2_HI - ((s * (f - R) - dk * LN2_LO) - f)

# ---------------------------------------------------------------- pow
static var BP := [_words(0x3FF00000, 0x00000000), _words(0x3FF80000, 0x00000000)] # [1.0, 1.5]
static var DP_H := [_words(0x00000000, 0x00000000), _words(0x3FE2B803, 0x40000000)] # [0.0, 5.84962487220764160156e-01]
static var DP_L := [_words(0x00000000, 0x00000000), _words(0x3E4CFDEB, 0x43CFD006)] # [0.0, 1.35003920212974897128e-08]
static var TWO53 := _words(0x43400000, 0x00000000) # 9007199254740992.0
static var L1 := _words(0x3FE33333, 0x33333303) # 5.99999999999994648725e-01
static var L2 := _words(0x3FDB6DB6, 0xDB6FABFF) # 4.28571428578550184252e-01
static var L3 := _words(0x3FD55555, 0x518F264D) # 3.33333329818377432918e-01
static var L4 := _words(0x3FD17460, 0xA91D4101) # 2.72728123808534006489e-01
static var L5 := _words(0x3FCD864A, 0x93C9DB65) # 2.30660745775561754067e-01
static var L6 := _words(0x3FCA7E28, 0x4A454EEF) # 2.06975017800338417784e-01
static var LG2_ := _words(0x3FE62E42, 0xFEFA39EF) # 6.93147180559945286227e-01
static var LG2_H := _words(0x3FE62E43, 0x00000000) # 6.93147182464599609375e-01
static var LG2_L := _words(0xBE205C61, 0x0CA86C39) # -1.90465429995776804525e-09
static var OVT := _words(0x3C971547, 0x652B82FE) # 8.0085662595372944372e-17
static var CP := _words(0x3FEEC709, 0xDC3A03FD) # 9.61796693925975554329e-01
static var CP_H := _words(0x3FEEC709, 0xE0000000) # 9.61796700954437255859e-01
static var CP_L := _words(0xBE3E2FE0, 0x145B01F5) # -7.02846165095275826516e-09
static var IVLN2 := _words(0x3FF71547, 0x652B82FE) # 1.44269504088896338700e+00
static var IVLN2_H := _words(0x3FF71547, 0x60000000) # 1.44269502162933349609e+00
static var IVLN2_L := _words(0x3E54AE0B, 0xF85DDF44) # 1.92596299112661746887e-08

static func _scalbn(x: float, n: int) -> float:
	while n > 1000: x *= pow(2.0, 1000); n -= 1000
	while n < -1000: x *= pow(2.0, -1000); n += 1000
	return x * pow(2.0, n) # a power of two: exact, so this rounds once, as scalbn does

static func jpow(x: float, y: float) -> float:
	var hx := _hi(x)
	var lx := _lo(x)
	var hy := _hi(y)
	var ly := _lo(y)
	var ix := hx & 0x7fffffff
	var iy := hy & 0x7fffffff
	if (iy | ly) == 0: return 1.0
	if ix > 0x7ff00000 or (ix == 0x7ff00000 and lx != 0) or iy > 0x7ff00000 or (iy == 0x7ff00000 and ly != 0): return x + y
	# JavaScript: 1 ** ±Infinity and (-1) ** ±Infinity are NaN (V8 checks this before calling fdlibm)
	if iy == 0x7ff00000 and ly == 0 and ((ix - 0x3ff00000) | lx) == 0: return NAN
	var yisint := 0
	var k: int
	var j: int
	if hx < 0:
		if iy >= 0x43400000: yisint = 2
		elif iy >= 0x3ff00000:
			k = (iy >> 20) - 0x3ff
			if k > 20:
				j = ly >> (52 - k)
				if ((j << (52 - k)) & 0xFFFFFFFF) == ly: yisint = 2 - (j & 1)
			elif ly == 0:
				j = iy >> (20 - k)
				if (j << (20 - k)) == iy: yisint = 2 - (j & 1)
	if ly == 0:
		if iy == 0x7ff00000:
			if ((ix - 0x3ff00000) | lx) == 0: return 1.0
			elif ix >= 0x3ff00000: return y if hy >= 0 else 0.0
			else: return -y if hy < 0 else 0.0
		if iy == 0x3ff00000:
			return 1.0 / x if hy < 0 else x
		if hy == 0x40000000: return x * x
		if hy == 0x3fe00000 and hx >= 0: return sqrt(x)
	var ax := absf(x)
	var z: float
	if lx == 0:
		if ix == 0x7ff00000 or ix == 0 or ix == 0x3ff00000:
			z = ax
			if hy < 0: z = 1.0 / z
			if hx < 0:
				if ((ix - 0x3ff00000) | yisint) == 0: z = NAN
				elif yisint == 1: z = -z
			return z
	var n := ((hx & 0xFFFFFFFF) >> 31) - 1
	if (n | yisint) == 0: return NAN
	var s := 1.0
	if (n | (yisint - 1)) == 0: s = -1.0
	var t: float
	var t1: float
	var t2: float
	var u: float
	var v: float
	var w: float
	if iy > 0x41e00000:
		if iy > 0x43f00000:
			if ix <= 0x3fefffff: return HUGE * HUGE if hy < 0 else TINY * TINY
			if ix >= 0x3ff00000: return HUGE * HUGE if hy > 0 else TINY * TINY
		if ix < 0x3fefffff: return s * HUGE * HUGE if hy < 0 else s * TINY * TINY
		if ix > 0x3ff00000: return s * HUGE * HUGE if hy > 0 else s * TINY * TINY
		t = ax - 1.0
		w = (t * t) * (0.5 - t * (THIRD - t * 0.25))
		u = IVLN2_H * t
		v = t * IVLN2_L - w * IVLN2
		t1 = u + v
		t1 = _set_lo(t1, 0)
		t2 = v - (t1 - u)
	else:
		n = 0
		if ix < 0x00100000:
			ax *= TWO53; n -= 53; ix = _hi(ax)
		n += (ix >> 20) - 0x3ff
		j = ix & 0x000fffff
		ix = j | 0x3ff00000
		if j <= 0x3988E: k = 0
		elif j < 0xBB67A: k = 1
		else:
			k = 0; n += 1; ix -= 0x00100000
		ax = _set_hi(ax, ix)
		u = ax - BP[k]
		v = 1.0 / (ax + BP[k])
		var ss := u * v
		var s_h := _set_lo(ss, 0)
		var t_h := _words(((ix >> 1) | 0x20000000) + 0x00080000 + (k << 18), 0)
		var t_l: float = ax - (t_h - BP[k])
		var s_l: float = v * ((u - s_h * t_h) - s_h * t_l)
		var s2 := ss * ss
		var r := s2 * s2 * (L1 + s2 * (L2 + s2 * (L3 + s2 * (L4 + s2 * (L5 + s2 * L6)))))
		r += s_l * (s_h + ss)
		s2 = s_h * s_h
		t_h = 3.0 + s2 + r
		t_h = _set_lo(t_h, 0)
		t_l = r - ((t_h - 3.0) - s2)
		u = s_h * t_h
		v = s_l * t_h + t_l * ss
		var p_h0 := u + v
		p_h0 = _set_lo(p_h0, 0)
		var p_l0 := v - (p_h0 - u)
		var z_h := CP_H * p_h0
		var z_l: float = CP_L * p_h0 + p_l0 * CP + DP_L[k]
		t = float(n)
		t1 = (((z_h + z_l) + DP_H[k]) + t)
		t1 = _set_lo(t1, 0)
		t2 = z_l - (((t1 - t) - DP_H[k]) - z_h)
	var y1 := _set_lo(y, 0)
	var p_l := (y - y1) * t1 + y * t2
	var p_h := y1 * t1
	z = p_l + p_h
	j = _hi(z)
	var i := _lo(z)
	if j >= 0x40900000:
		if ((j - 0x40900000) | i) != 0: return s * HUGE * HUGE
		elif p_l + OVT > z - p_h: return s * HUGE * HUGE
	elif (j & 0x7fffffff) >= 0x4090cc00:
		if (((j & 0xFFFFFFFF) - 0xc090cc00) | i) != 0: return s * TINY * TINY
		elif p_l <= z - p_h: return s * TINY * TINY
	i = j & 0x7fffffff
	k = (i >> 20) - 0x3ff
	n = 0
	if i > 0x3fe00000:
		n = j + (0x00100000 >> (k + 1))
		k = ((n & 0x7fffffff) >> 20) - 0x3ff
		t = _words(n & ~(0x000fffff >> k), 0)
		n = ((n & 0x000fffff) | 0x00100000) >> (20 - k)
		if j < 0: n = -n
		p_h -= t
	t = p_l + p_h
	t = _set_lo(t, 0)
	u = t * LG2_H
	v = (p_l - (t - p_h)) * LG2_ + t * LG2_L
	z = u + v
	w = v - (z - u)
	t = z * z
	t1 = z - t * (P1 + t * (P2 + t * (P3 + t * (P4 + t * P5))))
	# V8's port groups this differently from fdlibm's (z*t1)/(t1-two)-(w+z*w); Math.pow follows V8's
	var r2 := (z * t1) / ((t1 - 2.0) - (w + z * w))
	z = 1.0 - (r2 - z)
	j = _hi(z)
	j += (n << 20)
	if (j >> 20) <= 0: z = _scalbn(z, n)
	else: z = _set_hi(z, j)
	return s * z
