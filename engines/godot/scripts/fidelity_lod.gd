extends RefCounted
## Preserve every base surface. Additional index buffers are selected by screen-space error only.

static func prepare(state: GLTFState) -> Dictionary:
	var started: int = Time.get_ticks_usec()
	var prepared: int = 0; var surfaces: int = 0; var levels: int = 0; var skipped: int = 0
	for resource: GLTFMesh in state.get_meshes():
		var mesh: ImporterMesh = resource.mesh
		if not mesh or mesh.get_blend_shape_count() > 0: skipped += 1; continue
		var triangles: int = 0; var eligible: bool = true
		for surface: int in mesh.get_surface_count():
			if mesh.get_surface_primitive_type(surface) != Mesh.PRIMITIVE_TRIANGLES: eligible = false; break
			if mesh.get_surface_format(surface) & (Mesh.ARRAY_FORMAT_BONES | Mesh.ARRAY_FORMAT_WEIGHTS): eligible = false; break
			var arrays: Array = mesh.get_surface_arrays(surface)
			triangles += (arrays[Mesh.ARRAY_INDEX].size() if arrays[Mesh.ARRAY_INDEX] != null else arrays[Mesh.ARRAY_VERTEX].size()) / 3
		if not eligible or triangles < 1024: skipped += 1; continue
		mesh.generate_lods(25.0, 60.0, [])
		prepared += 1
		for surface: int in mesh.get_surface_count():
			var count: int = mesh.get_surface_lod_count(surface)
			if count > 0: surfaces += 1; levels += count
	return {"algorithm":"meshoptimizer-screen-error/1","prepared_meshes":prepared,"lod_surfaces":surfaces,"lod_levels":levels,"skipped_meshes":skipped,"prepare_ms":float(Time.get_ticks_usec()-started)/1000.0}

static func apply(viewport: Viewport, mode: String, quality: String) -> void:
	# Zero is Godot's documented full-detail setting. Profile/resolution never edits the base mesh.
	viewport.mesh_lod_threshold = 0.0 if mode == "full" else (1.0 if quality == "high" else 2.0)
