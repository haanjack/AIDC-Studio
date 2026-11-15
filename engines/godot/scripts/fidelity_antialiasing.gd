extends RefCounted
## Raster-only choices: no camera, light, geometry or field changes.
const MODES:Array[String]=["auto","off","msaa2","msaa4","taa","fsr2"]
static func apply(viewport:Viewport,requested:String,profile:String,renderer:String)->Dictionary:
	var advanced:bool=renderer=="forward_plus"
	var effective:String=("msaa4" if profile=="high" and advanced else "msaa2") if requested=="auto" else requested
	var reason:String=""
	if effective in ["taa","fsr2"] and not advanced:
		effective="msaa2";reason="Temporal AA requires Forward+"
	elif effective=="fsr2" and viewport.scaling_3d_scale>1.0001:
		effective="msaa4";reason="FSR2 supports 3D resolution up to 100%"
	if effective!="taa":viewport.use_taa=false
	viewport.scaling_3d_mode=Viewport.SCALING_3D_MODE_FSR2 if effective=="fsr2" else Viewport.SCALING_3D_MODE_BILINEAR
	viewport.use_taa=effective=="taa"
	viewport.msaa_3d=Viewport.MSAA_2X if effective=="msaa2" else Viewport.MSAA_4X if effective=="msaa4" else Viewport.MSAA_DISABLED
	viewport.screen_space_aa=Viewport.SCREEN_SPACE_AA_DISABLED
	viewport.fsr_sharpness=.2
	return {"requested":requested,"effective":effective,"fallback":not reason.is_empty(),"reason":reason,"taa":viewport.use_taa,"msaa_samples":2 if effective=="msaa2" else 4 if effective=="msaa4" else 0,"upscaler":"fsr2" if effective=="fsr2" else "bilinear","render_scale":viewport.scaling_3d_scale,"fsr_sharpness":viewport.fsr_sharpness,"temporal":effective in ["taa","fsr2"]}
