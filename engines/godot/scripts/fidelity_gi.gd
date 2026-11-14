extends RefCounted
## Voxel cache is bound to the imported bytes and resolved lighting, never a filename alone.

const SCHEMA := "aidc.voxel-cache/1"
const BAKE_REVISION := 1

static func descriptor(source_sha: String, lighting: Array, bounds: AABB, subdivisions: int, engine: Dictionary) -> Dictionary:
	return {"schema": SCHEMA, "bake_revision": BAKE_REVISION, "source_sha256": source_sha,
		"engine": engine, "lighting": lighting, "position": [bounds.get_center().x, bounds.get_center().y, bounds.get_center().z],
		"size": [bounds.size.x, bounds.size.y, bounds.size.z], "subdivisions": subdivisions,
		"interior": true, "two_bounces": true, "propagation": 0.5, "bias": 0.0, "normal_bias": 1.0}

static func cache_key(input: Dictionary) -> String:
	return JSON.stringify(input).sha256_text()

static func bake_source(root: Node3D, parent: Node3D) -> Dictionary:
	# Godot's MultiMesh bake path omits material overrides. Expand a temporary bake-only
	# tree with exact transforms/materials; render geometry and equipment IDs stay untouched.
	var proxy := Node3D.new(); proxy.name = "AIDC_VoxelBakeSource"; parent.add_child(proxy)
	var count: int = 0
	for node: Node in root.find_children("*", "GeometryInstance3D", true, false):
		if not node.is_visible_in_tree() or node.gi_mode != GeometryInstance3D.GI_MODE_STATIC: continue
		if not node is MeshInstance3D and not node is MultiMeshInstance3D: continue
		var mesh: Mesh; var copies: int = 1; var multi: MultiMesh
		if node is MeshInstance3D: mesh = node.mesh
		else:
			multi = node.multimesh
			if not multi: continue
			mesh = multi.mesh; copies = multi.instance_count if multi.visible_instance_count < 0 else multi.visible_instance_count
		if not mesh: continue
		for index in range(copies):
			var instance := MeshInstance3D.new(); instance.mesh = mesh
			instance.layers = 0; instance.gi_mode = GeometryInstance3D.GI_MODE_STATIC
			proxy.add_child(instance)
			instance.global_transform = node.global_transform * (multi.get_instance_transform(index) if multi else Transform3D.IDENTITY)
			for surface in range(mesh.get_surface_count()):
				var material: Material = node.get_active_material(surface) if node is MeshInstance3D else (node.material_override if node.material_override else mesh.surface_get_material(surface))
				if multi and multi.use_colors and material is BaseMaterial3D and material.vertex_color_use_as_albedo:
					material = material.duplicate(); material.albedo_color *= multi.get_instance_color(index)
				instance.set_surface_override_material(surface, material)
			count += 1
	return {"root": proxy, "instances": count}

static func prepare(root: Node3D, parent: Node3D, input: Dictionary, directory: String) -> Dictionary:
	var key: String = cache_key(input)
	var resource_path: String = directory.path_join(key + ".res")
	var metadata_path: String = directory.path_join(key + ".json")
	var probe := VoxelGI.new(); probe.name = "AIDC_VoxelGI"
	probe.size = Vector3(input.size[0], input.size[1], input.size[2])
	probe.subdiv = {64: VoxelGI.SUBDIV_64, 128: VoxelGI.SUBDIV_128, 256: VoxelGI.SUBDIV_256}[int(input.subdivisions)]
	parent.add_child(probe); probe.global_position = Vector3(input.position[0], input.position[1], input.position[2])
	var started: int = Time.get_ticks_usec()
	var input_json: String = JSON.stringify(input)
	var cache_reason: String = "missing"
	if FileAccess.file_exists(metadata_path) and FileAccess.file_exists(resource_path):
		var previous: Variant = JSON.parse_string(FileAccess.get_file_as_string(metadata_path))
		# JSON parsing changes numeric/StringName variant types. Compare the exact serialized
		# descriptor string, which survives the metadata round-trip without weakening identity.
		if previous is Dictionary and previous.get("input_json") == input_json and previous.get("key") == key and previous.get("resource_sha256") == FileAccess.get_sha256(resource_path):
			var cached: Resource = ResourceLoader.load(resource_path, "VoxelGIData", ResourceLoader.CACHE_MODE_IGNORE)
			if cached is VoxelGIData and cached.get_data_cells().size() > 0:
				probe.data = cached
				return {"ok": true, "node": probe, "record": _record(probe, key, resource_path, "hit", started, 0, "verified")}
		cache_reason = "invalid-or-corrupt"
	var source: Dictionary = bake_source(root, parent)
	probe.bake(source.root)
	source.root.free()
	if not probe.data or probe.data.get_data_cells().is_empty():
		probe.free(); return {"ok": false, "error": "VoxelGI bake produced no geometry cells"}
	probe.data.interior = true; probe.data.use_two_bounces = true
	probe.data.propagation = 0.5; probe.data.bias = 0.0; probe.data.normal_bias = 1.0
	var error: Error = DirAccess.make_dir_recursive_absolute(directory)
	if error != OK:
		probe.free(); return {"ok": false, "error": "Cannot create VoxelGI cache directory: %s" % error}
	# Resource is written before its checksum record. Interrupted/partial pairs fail validation.
	error = ResourceSaver.save(probe.data, resource_path)
	if error != OK:
		probe.free(); return {"ok": false, "error": "Cannot save VoxelGI data: %s" % error}
	var metadata: FileAccess = FileAccess.open(metadata_path, FileAccess.WRITE)
	if not metadata:
		probe.free(); return {"ok": false, "error": "Cannot save VoxelGI cache identity"}
	metadata.store_string(JSON.stringify({"key": key, "input": input, "input_json": input_json, "resource_sha256": FileAccess.get_sha256(resource_path)}, "\t"))
	metadata.close()
	return {"ok": true, "node": probe, "record": _record(probe, key, resource_path, "baked", started, int(source.instances), cache_reason)}

static func _record(probe: VoxelGI, key: String, path: String, state: String, started: int, instances: int, reason: String) -> Dictionary:
	return {"key": key, "state": state, "reason": reason, "resource": path, "resource_sha256": FileAccess.get_sha256(path),
		"prepare_ms": float(Time.get_ticks_usec() - started) / 1000.0, "baked_instances": instances,
		"data_bytes": probe.data.get_data_cells().size(), "octree_bytes": probe.data.get_octree_cells().size(),
		"file_bytes": FileAccess.get_file_as_bytes(path).size(), "size_m": [probe.size.x, probe.size.y, probe.size.z]}
