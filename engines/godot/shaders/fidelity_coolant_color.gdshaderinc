uniform vec4 flow_color : source_color = vec4(1.0);
uniform float flow_direction = 1.0;

vec3 coolant_color(float distance_m, float seconds, float facing) {
	// Uniform illustrative speed. The planned connection has no solved velocity.
	float phase = fract((flow_direction * distance_m - seconds * 0.65) / 0.55);
	float crest = smoothstep(0.14, 0.38, phase) * (1.0 - smoothstep(0.42, 0.58, phase));
	return mix(flow_color.rgb, vec3(0.92, 0.97, 1.0), crest * 0.40) * mix(0.64, 1.0, facing);
}
