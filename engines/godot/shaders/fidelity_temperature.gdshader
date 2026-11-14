shader_type spatial;
render_mode unshaded, cull_disabled, blend_mix, depth_draw_never, fog_disabled;
#include "res://shaders/fidelity_analysis.gdshaderinc"
uniform sampler2D cell_data : filter_nearest, repeat_disable;
uniform float opacity : hint_range(0.0, 1.0) = 0.45;
void fragment() {
	vec2 cell = texture(cell_data, UV).rg;
	if (cell.g < 0.5) discard;
	ALBEDO = aidc_temperature_rgb(cell.r,vec2(20.0,45.0));
	ALPHA = opacity;
}
