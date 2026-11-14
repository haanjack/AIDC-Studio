extends RefCounted
## Analysis stays visible to the inspection camera, outside physical GI/probe capture.
const LAYER: int = 1 << 19
const PHYSICAL_MASK: int = ((1 << 20) - 1) ^ LAYER
const TEMPERATURE_RANGE := Vector2(20,45)
static func configure_probe(probe: ReflectionProbe) -> void:
	probe.cull_mask = PHYSICAL_MASK
static func configure_visual(node: GeometryInstance3D) -> void:
	node.layers = LAYER
	node.gi_mode = GeometryInstance3D.GI_MODE_DISABLED
	node.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
static func temperature_colour(value: float, limits: Vector2 = TEMPERATURE_RANGE) -> Color:
	var fraction: float = clampf((value-limits.x)/maxf(.1,limits.y-limits.x),0,1)
	return Color.from_hsv((1-fraction)*.667,.95,1)
