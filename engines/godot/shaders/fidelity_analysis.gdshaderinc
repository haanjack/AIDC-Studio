vec3 aidc_temperature_rgb(float temperature_c, vec2 limits) {
	float fraction = clamp((temperature_c - limits.x) / max(0.1, limits.y - limits.x), 0.0, 1.0);
	float hue = (1.0 - fraction) * 0.667;
	vec3 p = abs(fract(vec3(hue) + vec3(0.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0);
	return mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), 0.95);
}
