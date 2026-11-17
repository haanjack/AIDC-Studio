extends SceneTree
const Appearance=preload("res://scripts/fidelity_appearance.gd")
const Batching=preload("res://scripts/fidelity_batching.gd")
func _initialize()->void:
	call_deferred("_run")
func _run()->void:
	var directory:String=""
	for arg:String in OS.get_cmdline_user_args():
		if arg.begins_with("--output="):directory=arg.trim_prefix("--output=")
	assert(not directory.is_empty());DirAccess.make_dir_recursive_absolute(directory)
	var scene:=Node3D.new();root.add_child(scene)
	var material:=StandardMaterial3D.new();material.albedo_color=Color(.7,.75,.8);material.roughness=.63
	var texture:=GradientTexture2D.new();texture.gradient=Gradient.new();material.roughness_texture=texture
	var mesh:=BoxMesh.new();mesh.material=material;var floors:Array[MeshInstance3D]=[]
	for i:int in 3:
		var node:=MeshInstance3D.new();node.mesh=mesh;node.name="Floor%d"%i;node.set_meta("extras",{"aidcSurface":"floor"});node.position.x=i;scene.add_child(node);floors.append(node)
	var server:=MeshInstance3D.new();server.name="Server";server.mesh=mesh;scene.add_child(server)
	var review:Dictionary={"project":{"id":"fixture-project","hallId":"hall-a"}}
	var style:=Appearance.new();style.configure(scene,review,directory,false)
	var checks:Dictionary={"defaults":style.settings==Appearance.defaults(),"no_default_override":floors.all(func(n:MeshInstance3D)->bool:return n.get_surface_override_material(0)==null),"default_gi":style.gi_signature().is_empty(),"three_floors":style.summary().floor_surfaces==3}
	var stats:Dictionary=Batching.apply(scene);checks.floor_identity=floors.all(func(n:MeshInstance3D)->bool:return is_instance_valid(n)) and stats.batches==0
	var custom:Dictionary={"light_gain":1.5,"light_color":"warm","floor_finish":"glossy","floor_color":"#335577"};checks.apply=style.set_settings(custom)
	var changed:BaseMaterial3D=floors[0].get_active_material(0)
	checks.isolated=changed!=material and server.get_active_material(0)==material and is_equal_approx(material.roughness,.63) and material.albedo_color==Color(.7,.75,.8)
	checks.real_parameters=is_equal_approx(changed.roughness,.2) and changed.albedo_color==Color("#335577") and changed.roughness_texture==texture
	checks.mesh_untouched=floors.all(func(n:MeshInstance3D)->bool:return n.mesh==mesh)
	checks.custom_gi=not style.gi_signature().is_empty();checks.save=style.save()
	style.set_settings(Appearance.defaults());checks.reset=floors.all(func(n:MeshInstance3D)->bool:return n.get_surface_override_material(0)==null) and style.gi_signature().is_empty()
	var loaded:=Appearance.new();loaded.configure(scene,review,directory);checks.reload=loaded.settings==custom and loaded.summary().load=="saved"
	loaded.set_settings(Appearance.defaults());checks.atomic_replace=loaded.save()
	var other:=Appearance.new();other.configure(scene,{"project":{"id":"fixture-project","hallId":"hall-b"}},directory);checks.hall_scope=other.settings==Appearance.defaults()
	var bad:Dictionary=custom.duplicate(true);bad.light_gain=NAN;checks.reject_nan=not Appearance.valid(bad)
	bad=custom.duplicate(true);bad.floor_color="#1234";checks.reject_colour=not Appearance.valid(bad)
	var file:=FileAccess.open(loaded._path,FileAccess.WRITE);file.store_string("invalid");file.close()
	var invalid:=Appearance.new();invalid.configure(scene,review,directory);checks.corrupt_defaults=invalid.settings==Appearance.defaults() and invalid.summary().load=="invalid-saved-settings"
	var passed:bool=checks.values().all(func(value:bool)->bool:return value);var report:Dictionary={"passed":passed,"checks":checks};file=FileAccess.open(directory.path_join("appearance-unit.json"),FileAccess.WRITE);file.store_string(JSON.stringify(report,"\t"));file.close();print(JSON.stringify(report));scene.free();quit(0 if passed else 1)
