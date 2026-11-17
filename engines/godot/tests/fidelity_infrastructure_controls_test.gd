extends SceneTree
const Viewer=preload("res://scripts/fidelity_viewer.gd")
const Infrastructure=preload("res://scripts/fidelity_infrastructure.gd")
var output:String=""
func _initialize()->void:
	for arg:String in OS.get_cmdline_user_args():
		if arg.begins_with("--output="):output=arg.trim_prefix("--output=")
	create_timer(150).timeout.connect(func():quit(2))
	call_deferred("_run")
func _frames(count:int)->void:
	for i:int in count:await RenderingServer.frame_post_draw
func _settle(viewer:Node3D)->void:
	await _frames(24)
	while viewer._reflections.busy():await _frames(1)
func _run()->void:
	DirAccess.make_dir_recursive_absolute(output)
	var viewer:=Viewer.new();root.add_child(viewer)
	while viewer.features.is_empty() or viewer._gi_preparing:await process_frame
	await _settle(viewer);viewer._navigation.enabled=false
	var record:Dictionary=viewer.manifest.get("infrastructure",{})
	var geometry:Dictionary=viewer._inspect(viewer.imported);var palette:Array=viewer.cable_materials.duplicate(true)
	var connections:Array=Infrastructure.grouped_items(record,"pipe").filter(func(i:Dictionary)->bool:return i.meta.get("kind")=="rack-handoff")
	var services:Array=Infrastructure.grouped_items(record,"service")
	var checks:Dictionary={"actual_renderer":DisplayServer.get_name()!="headless","record_valid":Infrastructure.valid(record),"logical_connections":connections.size()==record.rackConnections.size(),"service_volumes":not services.is_empty()}
	if not checks.values().all(func(v:bool)->bool:return v):print(JSON.stringify(checks));quit(1);return
	var source:String=viewer.manifest.scene.sha256
	var handoff:Dictionary=connections[0]
	var before:Vector3=viewer.camera.position
	viewer._locate_infrastructure(handoff);await _settle(viewer)
	checks.locate_camera=viewer.camera.position.distance_to(before)>.1 and not viewer._navigation.walking
	checks.outline=is_instance_valid(viewer._infrastructure_outline) and viewer._infrastructure_outline.mesh.get_surface_count()==1
	viewer.ui.hide();root.get_texture().get_image().save_png(output.path_join("selected-handoff.png"))
	var service:Dictionary=services.filter(func(i:Dictionary)->bool:return i.sourceId==handoff.meta.equipmentId)[0]
	viewer._locate_infrastructure(service);await _settle(viewer)
	checks.service_description=Infrastructure.describe(record,service).contains("not certified")
	root.get_texture().get_image().save_png(output.path_join("service-zone.png"))
	viewer._locate_infrastructure({});await _frames(2);checks.clear=not is_instance_valid(viewer._infrastructure_outline)
	checks.geometry=viewer._inspect(viewer.imported)==geometry;checks.palette=viewer.cable_materials==palette
	checks.source=viewer.manifest.scene.sha256==source;checks.no_solver=viewer._flow==null
	var passed:bool=checks.values().all(func(v:bool)->bool:return v)
	var file:=FileAccess.open(output.path_join("controls.json"),FileAccess.WRITE)
	file.store_string(JSON.stringify({"passed":passed,"checks":checks,"source_sha256":source,"selected":handoff.id,"service":service,"connection_count":connections.size(),"service_count":services.size()},"\t"));file.close()
	print(JSON.stringify({"passed":passed,"checks":checks}));viewer.free();await _frames(4);quit(0 if passed else 1)
