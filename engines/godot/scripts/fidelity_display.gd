extends RefCounted
## Display transforms only. They never alter illumination inputs, geometry, camera pose or solver data.
static func apply(environment: Environment, requested: String, exposure_ev: float, renderer: String) -> Dictionary:
	var agx_available: bool = renderer == "forward_plus"
	var effective: String = ("agx" if agx_available else "aces") if requested == "auto" else requested
	var fallback: bool = effective == "agx" and not agx_available
	if fallback: effective = "aces"
	environment.tonemap_mode = Environment.TONE_MAPPER_AGX if effective == "agx" else Environment.TONE_MAPPER_ACES
	environment.tonemap_exposure = pow(2.0,exposure_ev)
	# The LDR Compatibility path cannot preserve the same HDR range; keep its existing white point.
	var aces_white: float = 6.0 if agx_available else 1.0
	environment.tonemap_white = aces_white
	environment.tonemap_agx_white = 16.29; environment.tonemap_agx_contrast = 1.25
	environment.glow_intensity = .2; environment.glow_bloom = 0.0
	return {"requested":requested,"effective":effective,"fallback":fallback,"exposure_ev":exposure_ev,"exposure_multiplier":environment.tonemap_exposure,"aces_white":aces_white,"agx_white":16.29,"agx_contrast":1.25,"glow_intensity":.2,"glow_bloom":0.0}
