uniform vec4 flow_color : source_color = vec4(1.0);

vec3 coolant_color(float facing) {
	return flow_color.rgb * mix(0.64, 1.0, facing);
}
