extends SceneTree
const LOD=preload("res://scripts/fidelity_lod.gd")
func _initialize()->void:call_deferred("_run")
func _digest(value:Variant)->String:
	var h:=HashingContext.new();h.start(HashingContext.HASH_SHA256);h.update(var_to_bytes(value));return h.finish().hex_encode()
func _run()->void:
	var sphere:=SphereMesh.new();sphere.radial_segments=96;sphere.rings=48;sphere.material=StandardMaterial3D.new()
	var im:=ImporterMesh.from_mesh(sphere);var source:Array=im.get_surface_arrays(0);var digest:String=_digest(source)
	var material:Material=im.get_surface_material(0)
	var gltf:=GLTFMesh.new();gltf.mesh=im
	var state:=GLTFState.new();state.set_meshes([gltf])
	var record:Dictionary=LOD.prepare(state)
	var checks:Dictionary={"base_attributes_unchanged":digest==_digest(im.get_surface_arrays(0)),"material_preserved":material==im.get_surface_material(0),"levels_generated":im.get_surface_lod_count(0)>0}
	var last_count:int=source[Mesh.ARRAY_INDEX].size()
	for i:int in im.get_surface_lod_count(0):
		var indices:PackedInt32Array=im.get_surface_lod_indices(0,i)
		checks["level_%d_valid"%i]=indices.size()>0 and indices.size()<last_count and indices.size()%3==0 and im.get_surface_lod_size(0,i)>0
		for index:int in indices:
			if index<0 or index>=source[Mesh.ARRAY_VERTEX].size():checks["level_%d_valid"%i]=false
		last_count=indices.size()
	LOD.apply(root,"adaptive","normal");checks.normal_threshold=root.mesh_lod_threshold==2
	LOD.apply(root,"adaptive","high");checks.high_threshold=root.mesh_lod_threshold==1
	LOD.apply(root,"full","normal");checks.normal_full=root.mesh_lod_threshold==0
	LOD.apply(root,"full","high");checks.high_full=root.mesh_lod_threshold==0
	var passed:bool=checks.values().all(func(v:bool)->bool:return v)
	print(JSON.stringify({"passed":passed,"checks":checks,"record":record}));quit(0 if passed else 1)
