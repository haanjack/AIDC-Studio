extends SceneTree
const Viewer=preload("res://scripts/fidelity_viewer.gd")
const Analysis=preload("res://scripts/fidelity_analysis.gd")
var output:String=""
class InputGuard extends Node:
	func _input(_event:InputEvent)->void:get_viewport().set_input_as_handled()
func _initialize()->void:
	for arg:String in OS.get_cmdline_user_args():
		if arg.begins_with("--output="):output=arg.trim_prefix("--output=")
	call_deferred("_run")
func _frames(amount:int)->void:
	for i:int in amount:await RenderingServer.frame_post_draw
func _arrays(field:RefCounted)->Array:
	var values:Array=[]
	for data:PackedByteArray in [field.temperature.to_byte_array(),field.velocity.to_byte_array(),field.solid,field.faces[0],field.faces[1],field.faces[2]]:
		var hash:=HashingContext.new();hash.start(HashingContext.HASH_SHA256);hash.update(data);values.append(hash.finish().hex_encode())
	return values
func _run()->void:
	DirAccess.make_dir_recursive_absolute(output)
	var viewer:=Viewer.new();root.add_child(viewer)
	while viewer.features.is_empty() or viewer._gi_preparing:await process_frame
	assert(viewer._flow and viewer._temperature)
	root.add_child(InputGuard.new());viewer._flow_pause.button_pressed=true;viewer.ui.hide()
	var field_id:int=viewer._flow.get_instance_id();var before:Dictionary=viewer._flow.summary()
	var source:Array=_arrays(viewer._flow.field);var geometry:Dictionary=viewer._inspect(viewer.imported)
	var checks:Dictionary={"actual_renderer":DisplayServer.get_name()!="headless","hidden_default":not viewer._temperature.visible and viewer._temperature.texture==null}
	checks.analysis_isolated=viewer._flow._heads.layers==Analysis.LAYER and viewer._flow._heads.gi_mode==GeometryInstance3D.GI_MODE_DISABLED and viewer._temperature.plane.layers==Analysis.LAYER and viewer._reflection.cull_mask&Analysis.LAYER==0
	if viewer._flow._tails:checks.cpu_trails_isolated=viewer._flow._tails.layers==Analysis.LAYER and viewer._flow._tails.gi_mode==GeometryInstance3D.GI_MODE_DISABLED
	var records:Array=[];var visible_pixels:bool=false
	# Tilt the actual exported inspection view downwards for the horizontal section.
	var pose:Dictionary=viewer._initial_camera.duplicate(true);pose.position=pose.position.duplicate();pose.target=pose.target.duplicate()
	pose.position[1]=minf(viewer._temperature.bounds.end.z-.15,2.8);pose.target[1]=.8;viewer._apply_camera(pose)
	for quality:String in ["normal","high"]:
		var quality_index:int=1 if quality=="high" else 0
		viewer._quality_options.select(quality_index);viewer._quality_options.item_selected.emit(quality_index)
		while viewer._gi_preparing:await process_frame
		viewer._section_options.select(0);viewer._section_options.item_selected.emit(0);await _frames(32)
		var hidden:Image=root.get_texture().get_image();hidden.save_png(output.path_join(quality+"-hidden.png"))
		for index:int in [1,2,3]:
			viewer._section_options.select(index);viewer._section_options.item_selected.emit(index)
			var section:Node3D=viewer._temperature;var axis:int=section.axis
			var point:=Vector3(viewer.camera.global_position.x,-viewer.camera.global_position.z,viewer.camera.global_position.y)
			var direction:Vector3=-viewer.camera.global_basis.z;direction=Vector3(direction.x,-direction.z,direction.y)
			viewer._section_position.value=1.7 if axis==2 else clampf(point[axis]+direction[axis]*.7,section.bounds.position[axis]+.01,section.bounds.end[axis]-.01)
			viewer._section_opacity.value=.65;await _frames(32)
			var summary:Dictionary=section.summary();var image:Image=root.get_texture().get_image()
			image.save_png(output.path_join(quality+"-"+section.mode+".png"))
			var delta:Dictionary=hidden.compute_image_metrics(image,true);visible_pixels=visible_pixels or delta.mean>.005
			checks[quality+"_"+section.mode]=section.visible and summary.provenance=="solver" and summary.field_sha256==before.field_sha256 and summary.input_sha256==before.input_sha256 and absf(summary.section.position_m-viewer._section_position.value)<.00001 and summary.section.cell_index==floori((section.positions[axis]-section.field.origin[axis])/section.field.cs)
			records.append({"quality":quality,"section":summary,"luma_delta_mean":delta.mean})
	checks.section_pixels_present=visible_pixels
	var after:Dictionary=viewer._flow.summary()
	checks.field_object_preserved=viewer._flow.get_instance_id()==field_id
	checks.paused_flow_preserved=after.paused and after.elapsed_seconds==before.elapsed_seconds and after.count==before.count and after.input_sha256==before.input_sha256 and after.field_sha256==before.field_sha256
	checks.field_arrays_preserved=_arrays(viewer._flow.field)==source
	checks.geometry_preserved=viewer._inspect(viewer.imported)==geometry
	if after.has("diagnostic_readbacks"):checks.zero_diagnostic_readbacks=after.diagnostic_readbacks==0
	viewer._bridge_session="temperature-controls";viewer._bridge_control_path=output.path_join("control.json");viewer._bridge_state_path=output.path_join("state.json")
	var file:=FileAccess.open(viewer._bridge_control_path,FileAccess.WRITE);file.store_string(JSON.stringify({"schema":"aidc.native-control/1","sessionId":viewer._bridge_session,"sequence":1,"kind":"stale"}));file.close()
	viewer._bridge_poll(.3);await _frames(4)
	checks.stale_hides_all=viewer._bridge_stale and not viewer._flow.visible and not viewer._temperature.visible and viewer._temperature.stale
	checks.stale_controls_disabled=viewer._section_options.disabled and not viewer._section_position.editable
	viewer._temperature.set_mode("z");checks.stale_cannot_reveal=not viewer._temperature.visible
	var passed:bool=checks.values().all(func(value:bool)->bool:return value)
	var report:Dictionary={"passed":passed,"checks":checks,"records":records,"field_before":before,"field_after":after,"field_array_hashes":source,"source_sha256":viewer.manifest.scene.sha256,"adapter":RenderingServer.get_video_adapter_name(),"renderer":RenderingServer.get_current_rendering_method(),"geometry":geometry,"declared_slice_bounds":{"min":str(viewer._temperature.bounds.position),"max":str(viewer._temperature.bounds.end)}}
	file=FileAccess.open(output.path_join("temperature-controls.json"),FileAccess.WRITE);file.store_string(JSON.stringify(report,"\t"));file.close();print(JSON.stringify(report))
	viewer.free()
	for i:int in 4:await process_frame
	quit(0 if passed else 1)
