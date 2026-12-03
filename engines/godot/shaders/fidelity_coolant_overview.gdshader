shader_type spatial;
render_mode unshaded, cull_back, depth_test_disabled, depth_draw_never, shadows_disabled;

#include "res://shaders/fidelity_coolant_color.gdshaderinc"

void fragment() {
	float facing = clamp(dot(normalize(NORMAL), normalize(VIEW)), 0.0, 1.0);
	ALBEDO = coolant_color(UV.x, TIME, facing);
	// The SU overlay draws after the room and cutaway geometry and stays opaque.
	ALPHA = 1.0;
}
