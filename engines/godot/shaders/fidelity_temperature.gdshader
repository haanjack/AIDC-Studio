shader_type spatial;
render_mode unshaded, cull_disabled, blend_mix, depth_draw_never, fog_disabled;
uniform sampler2D cell_data : filter_nearest, repeat_disable;
uniform float opacity : hint_range(0.0, 1.0) = 0.45;
vec3 hsv_to_rgb(vec3 c) {
	vec3 p = abs(fract(c.xxx + vec3(0.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0);
	return c.z * mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), c.y);
}
void fragment() {
	vec2 cell = texture(cell_data, UV).rg;
	if (cell.g < 0.5) discard;
	float fraction = clamp((cell.r - 20.0) / 25.0, 0.0, 1.0);
	ALBEDO = hsv_to_rgb(vec3((1.0 - fraction) * 0.66, 0.85, 1.0));
	ALPHA = opacity;
}
