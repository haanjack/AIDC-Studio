extends SceneTree
const Contract=preload("res://scripts/fidelity_contract.gd")
const LOD=preload("res://scripts/fidelity_lod.gd")
var source:String="";var output:String=""
func _initialize()->void:
	for arg:String in OS.get_cmdline_user_args():
		if arg.begins_with("--source="):source=arg.trim_prefix("--source=")
		elif arg.begins_with("--output="):output=arg.trim_prefix("--output=")
	call_deferred("_run")
func _fingerprint(state:GLTFState)->Array:
	var values:Array=[]
	for resource:GLTFMesh in state.get_meshes():
		var mesh:ImporterMesh=resource.mesh
		for surface:int in mesh.get_surface_count():
			var h:=HashingContext.new();h.start(HashingContext.HASH_SHA256);h.update(var_to_bytes(mesh.get_surface_arrays(surface)))
			values.append({"hash":h.finish().hex_encode(),"material_id":mesh.get_surface_material(surface).get_instance_id() if mesh.get_surface_material(surface) else 0,"primitive":mesh.get_surface_primitive_type(surface)})
	return values
func _run()->void:
	var read:Dictionary=Contract.read_handoff(source);assert(read.ok)
	var doc:=GLTFDocument.new();var state:=GLTFState.new()
	assert(doc.append_from_buffer(read.scene_bytes,read.scene_path.get_base_dir(),state)==OK)
	var before:Array=_fingerprint(state);var record:Dictionary=LOD.prepare(state);var after:Array=_fingerprint(state)
	var passed:bool=before==after and record.lod_surfaces>0
	var report:Dictionary={"passed":passed,"source_sha256":read.manifest.scene.sha256,"checked_surfaces":before.size(),"base_attributes_indices_materials_unchanged":before==after,"lod":record}
	if not output.is_empty():
		var file:=FileAccess.open(output,FileAccess.WRITE);file.store_string(JSON.stringify(report,"\t"));file.close()
	print(JSON.stringify(report));quit(0 if passed else 1)
