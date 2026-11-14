extends RefCounted
## Optional background-only blur. CameraAttributesPhysical would override the exported FOV.
var mode: String = "off"
var manual_distance: float = 2.5
var strength: float = .025
var distance: float = 2.5
var camera: Camera3D
var renderer: String = ""
var attributes := CameraAttributesPractical.new()
var _last_distance: float = -1.0

func configure(view: Camera3D, method: String) -> void:
	camera = view; renderer = method
	attributes.auto_exposure_enabled = false; attributes.exposure_multiplier = 1.0
	attributes.dof_blur_near_enabled = false

func apply(value: String, distance_m: float, amount: float) -> void:
	mode = value; manual_distance = distance_m; strength = amount
	if enabled():
		camera.attributes = attributes; attributes.dof_blur_far_enabled = true
		attributes.dof_blur_amount = strength
	else:
		camera.attributes = null; attributes.dof_blur_far_enabled = false

func enabled() -> bool:
	return mode != "off" and renderer == "forward_plus"

func tick(target: Vector3, walking: bool) -> void:
	if not enabled(): return
	var next: float = manual_distance
	if mode == "target":
		# Inspection follows the actual orbit target; walking uses an explicit 2.5 m look-ahead.
		next = 2.5 if walking else clampf((target-camera.global_position).dot(-camera.global_basis.z),.2,50.0)
	if absf(_last_distance-next) < .001: return
	distance = next; _last_distance = next
	attributes.dof_blur_far_distance = distance+.8
	attributes.dof_blur_far_transition = maxf(2.0,distance*1.25)

func summary() -> Dictionary:
	return {"requested":mode,"effective":mode if enabled() else "off","fallback":mode != "off" and renderer != "forward_plus","focus_distance_m":distance,"manual_distance_m":manual_distance,"strength":strength,"near_blur":false,"far_start_m":attributes.dof_blur_far_distance if enabled() else 0.0,"focus_basis":"inspection-target-or-2.5m-walk-lookahead" if mode == "target" else "manual","automatic_exposure":false}
