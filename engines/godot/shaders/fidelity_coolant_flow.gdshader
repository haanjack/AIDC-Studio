shader_type spatial;
render_mode unshaded, cull_back, shadows_disabled;

#include "res://shaders/fidelity_coolant_color.gdshaderinc"

void fragment() {
	float facing = clamp(dot(normalize(NORMAL), normalize(VIEW)), 0.0, 1.0);
	ALBEDO = coolant_color(UV.x, TIME, facing);
}
