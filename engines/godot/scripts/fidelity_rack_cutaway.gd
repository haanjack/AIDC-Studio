extends RefCounted

const FADE := 0.78
var _parts: Dictionary = {}
var _batches: Dictionary = {}
var _faded: Dictionary = {}
var _replaced: Array[MultiMeshInstance3D] = []
var _temporary: Node3D

func index(root: Node3D) -> void:
	for part: MeshInstance3D in root.find_children("*", "MeshInstance3D", true, false):
		var id: String = part.get_meta("equipmentId", "")
		if id.is_empty(): continue
		if not _parts.has(id): _parts[id] = []
		_parts[id].append(part)
	for batch: MultiMeshInstance3D in root.find_children("*", "MultiMeshInstance3D", true, false):
		var ids: Dictionary = {}
		var sources: Array = batch.get_meta("aidcInstances", [])
		for i: int in sources.size():
			var id: String = sources[i].equipmentId
			if id.is_empty(): continue
			if not ids.has(id): ids[id] = []
			ids[id].append(i)
		for id: String in ids:
			if not _batches.has(id): _batches[id] = []
			_batches[id].append({"batch": batch, "indices": ids[id]})

func clear() -> void:
	for part: MeshInstance3D in _faded:
		part.transparency = _faded[part]
	_faded.clear()
	for batch: MultiMeshInstance3D in _replaced: batch.show()
	_replaced.clear()
	if is_instance_valid(_temporary):
		_temporary.hide()
		_temporary.queue_free()
		_temporary = null

func show_racks(root: Node3D, ids: Dictionary) -> void:
	clear()
	var selections: Dictionary = {}
	for id: String in ids:
		for part: MeshInstance3D in _parts.get(id, []):
			_faded[part] = part.transparency
			part.transparency = maxf(part.transparency, FADE)
		for entry: Dictionary in _batches.get(id, []):
			if not selections.has(entry.batch): selections[entry.batch] = {}
			for index: int in entry.indices: selections[entry.batch][index] = true
	for batch: MultiMeshInstance3D in selections:
		if not batch.visible: continue
		var original := batch.multimesh
		var indices: Dictionary = selections[batch]
		if not is_instance_valid(_temporary):
			_temporary = Node3D.new()
			root.add_child(_temporary)
		var others := MultiMesh.new()
		others.transform_format = MultiMesh.TRANSFORM_3D
		others.mesh = original.mesh
		others.instance_count = original.instance_count - indices.size()
		var offset := 0
		for i: int in original.instance_count:
			var pose := original.get_instance_transform(i)
			if i in indices:
				var part := MeshInstance3D.new()
				part.mesh = original.mesh
				part.transparency = FADE
				part.transform = pose
				_copy_render_state(batch, part)
			else:
				others.set_instance_transform(offset, pose)
				offset += 1
		if offset > 0:
			var rest := MultiMeshInstance3D.new()
			rest.multimesh = others
			_copy_render_state(batch, rest)
		batch.hide()
		_replaced.append(batch)

func _copy_render_state(source: MultiMeshInstance3D, part: GeometryInstance3D) -> void:
	part.material_override = source.material_override
	part.layers = source.layers
	part.cast_shadow = source.cast_shadow
	part.gi_mode = source.gi_mode
	_temporary.add_child(part)
