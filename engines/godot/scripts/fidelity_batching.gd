extends RefCounted
const Appearance=preload("res://scripts/fidelity_appearance.gd")
## Spatially bounded batches; preserve transforms and source identity for each repeated part.

static func apply(root: Node3D, cell_size_m: float = 2.0) -> Dictionary:
	assert(is_finite(cell_size_m) and cell_size_m >= 1.0 and cell_size_m <= 16.0)
	var buckets: Dictionary = {}
	var before: int = 0
	for candidate: Node in root.find_children("*", "MeshInstance3D", true, false):
		var node := candidate as MeshInstance3D
		before += 1
		# Floor style overrides must remain isolated from materials on equipment.
		if Appearance.is_floor(node):continue
		var extras: Variant = node.get_meta("extras", {})
		if extras is Dictionary and extras.has("aidcCableRole"): continue
		if not node.mesh or node.skin or not node.visible or node.get_child_count() > 0: continue
		var eligible: bool = true
		for surface in range(node.mesh.get_surface_count()):
			var material: Material = node.get_active_material(surface)
			if node.get_surface_override_material(surface) or not material is BaseMaterial3D or (material as BaseMaterial3D).transparency != BaseMaterial3D.TRANSPARENCY_DISABLED:
				eligible = false; break
		if not eligible: continue
		var point: Vector3 = node.global_position
		var key: String = "%s:%s:%s:%s:%s:%s:%s" % [node.mesh.get_instance_id(), node.material_override.get_instance_id() if node.material_override else 0, node.layers, node.cast_shadow, floori(point.x / cell_size_m), floori(point.y / cell_size_m), floori(point.z / cell_size_m)]
		if not buckets.has(key): buckets[key] = []
		buckets[key].append(node)
	var batches: int = 0; var merged: int = 0
	var inverse: Transform3D = root.global_transform.affine_inverse()
	for nodes: Array in buckets.values():
		if nodes.size() < 3: continue
		for offset in range(0, nodes.size(), 256):
			var chunk: Array = nodes.slice(offset, mini(offset + 256, nodes.size()))
			if chunk.size() < 3: continue
			var first := chunk[0] as MeshInstance3D
			var multi := MultiMesh.new(); multi.transform_format = MultiMesh.TRANSFORM_3D
			multi.mesh = first.mesh; multi.instance_count = chunk.size()
			var batch := MultiMeshInstance3D.new(); batch.name = "AIDC_Batch_%s" % batches
			batch.multimesh = multi; batch.material_override = first.material_override
			batch.layers = first.layers; batch.cast_shadow = first.cast_shadow; batch.gi_mode = first.gi_mode
			var sources: Array[Dictionary] = []
			for index in range(chunk.size()):
				var node := chunk[index] as MeshInstance3D
				multi.set_instance_transform(index, inverse * node.global_transform)
				sources.append({"path": str(root.get_path_to(node)), "equipmentId": node.get_meta("equipmentId", ""), "sourceNode": node.get_meta("aidcSourceNode", -1)})
			batch.set_meta("aidcInstances", sources); root.add_child(batch)
			for node: MeshInstance3D in chunk: node.free()
			batches += 1; merged += chunk.size()
	return {"before_mesh_nodes": before, "batches": batches, "merged_instances": merged, "spatial_cell_m": cell_size_m, "max_instances_per_batch": 256}
