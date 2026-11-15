extends SceneTree
## Audit every actual GLB instance against both native batch sizes, on a real backend.
const Contract=preload("res://scripts/fidelity_contract.gd")
const Batching=preload("res://scripts/fidelity_batching.gd")
const LOD=preload("res://scripts/fidelity_lod.gd")
var output:String=""
var handoff:String=""
func _initialize()->void:
	for arg:String in OS.get_cmdline_user_args():
		if arg.begins_with("--output="):output=arg.trim_prefix("--output=")
		if arg.begins_with("--handoff="):handoff=arg.trim_prefix("--handoff=")
	call_deferred("_run")
func _record(node:GeometryInstance3D,mesh:Mesh,transform:Transform3D,equipment:String)->Dictionary:
	var materials:Array=[]
	for i:int in mesh.get_surface_count():
		var m:Material=node.get_active_material(i) if node is MeshInstance3D else (node.material_override if node.material_override else mesh.surface_get_material(i))
		materials.append(m.get_instance_id() if m else 0)
	return {"mesh":mesh.get_instance_id(),"transform":transform,"materials":materials,"layers":node.layers,"shadow":node.cast_shadow,"gi":node.gi_mode,"equipment":equipment}
func _error(a:Transform3D,b:Transform3D)->float:
	var result:float=a.origin.distance_to(b.origin)
	for i:int in 3:result=maxf(result,a.basis[i].distance_to(b.basis[i]))
	return result
func _run()->void:
	DirAccess.make_dir_recursive_absolute(output);var checked:Dictionary=Contract.read_handoff(handoff)
	if not checked.ok:push_error(str(checked.error));quit(2);return
	var state:=GLTFState.new();var document:=GLTFDocument.new();var error:Error=document.append_from_buffer(checked.scene_bytes,checked.scene_path.get_base_dir(),state)
	if error!=OK:push_error("Actual GLB import failed");quit(2);return
	var lod:Dictionary=LOD.prepare(state);var original:Node3D=document.generate_scene(state);root.add_child(original)
	for node:Node in [original]+original.find_children("*","Node",true,false):
		var extras:Dictionary=node.get_meta("extras",{})
		if extras.has("equipmentId"):node.set_meta("equipmentId",str(extras.equipmentId))
		if node is GeometryInstance3D:node.gi_mode=GeometryInstance3D.GI_MODE_STATIC
	var expected:Dictionary={}
	for node:MeshInstance3D in original.find_children("*","MeshInstance3D",true,false):
		expected[str(original.get_path_to(node))]=_record(node,node.mesh,node.global_transform,str(node.get_meta("equipmentId","")))
	var checks:Dictionary={"actual_backend":DisplayServer.get_name()!="headless","source_instances":expected.size()>0};var records:Array=[]
	for cell:float in [8.0,2.0]:
		var candidate:Node3D=original.duplicate();root.add_child(candidate);var result:Dictionary=Batching.apply(candidate,cell);var actual:Dictionary={};var unique:bool=true
		for node:Node in candidate.find_children("*","GeometryInstance3D",true,false):
			if node is MeshInstance3D:
				var path:String=str(candidate.get_path_to(node));unique=unique and not actual.has(path)
				actual[path]=_record(node,node.mesh,node.global_transform,str(node.get_meta("equipmentId","")))
			elif node is MultiMeshInstance3D:
				var sources:Array=node.get_meta("aidcInstances");var multi:MultiMesh=node.multimesh
				for i:int in multi.instance_count:
					var path:String=sources[i].path;unique=unique and not actual.has(path)
					actual[path]=_record(node,multi.mesh,node.global_transform*multi.get_instance_transform(i),str(sources[i].equipmentId))
		var max_error:float=0;var metadata:bool=true
		for path:String in expected:
			if not actual.has(path):metadata=false;continue
			var a:Dictionary=actual[path];var e:Dictionary=expected[path];max_error=maxf(max_error,_error(a.transform,e.transform))
			for key:String in ["mesh","materials","layers","shadow","gi","equipment"]:metadata=metadata and a[key]==e[key]
		checks["cell_%d_all_instances"%int(cell)]=unique and actual.size()==expected.size()
		checks["cell_%d_original_resources"%int(cell)]=metadata
		checks["cell_%d_world_transforms"%int(cell)]=max_error<.00002
		records.append({"cell_m":cell,"instances":actual.size(),"max_transform_component_error":max_error,"batching":result});candidate.free()
	var passed:bool=checks.values().all(func(v:bool)->bool:return v)
	var report:Dictionary={"passed":passed,"checks":checks,"source_sha256":checked.manifest.scene.sha256,"records":records,"lod":lod,"renderer":RenderingServer.get_current_rendering_method(),"adapter":RenderingServer.get_video_adapter_name(),"resource_invariant":"same Mesh and active Material objects for every source path; base arrays/textures not replaced by batching"}
	var file:=FileAccess.open(output.path_join("batching-source.json"),FileAccess.WRITE);file.store_string(JSON.stringify(report,"\t"));file.close();print(JSON.stringify(report));original.free();quit(0 if passed else 1)
