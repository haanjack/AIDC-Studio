extends SceneTree
const Viewer=preload("res://scripts/fidelity_viewer.gd")
var output:String=""
var quick:bool=false
class InputGuard extends Node:
	func _input(_event:InputEvent)->void:get_viewport().set_input_as_handled()
func _initialize()->void:
	for arg:String in OS.get_cmdline_user_args():
		if arg.begins_with("--output="):output=arg.trim_prefix("--output=")
		if arg=="--quick":quick=true
	call_deferred("_run")
func _frames(n:int)->void:
	for i:int in n:await RenderingServer.frame_post_draw
func _settle(viewer:Node3D)->void:
	await _frames(1)
	while viewer._gi_preparing or viewer._reflections.busy():await process_frame
	await _frames(48)
func _hashes(field:RefCounted)->Array:
	var hashes:Array=[]
	for bytes:PackedByteArray in [field.temperature.to_byte_array(),field.velocity.to_byte_array(),field.solid,field.faces[0],field.faces[1],field.faces[2]]:
		var hash:=HashingContext.new();hash.start(HashingContext.HASH_SHA256);hash.update(bytes);hashes.append(hash.finish().hex_encode())
	return hashes
func _sample()->Dictionary:
	var samples:Array=[];var started:int=Time.get_ticks_usec();var last:int=started
	while samples.size()<90 or Time.get_ticks_usec()-started<2_000_000:
		await _frames(1);var now:int=Time.get_ticks_usec();samples.append(float(now-last)/1000.0);last=now
	return {"samples":samples.size(),"frame_mean_ms":samples.reduce(func(a:float,b:float)->float:return a+b)/samples.size()}
func _run()->void:
	DirAccess.make_dir_recursive_absolute(output);var viewer:=Viewer.new();root.add_child(viewer)
	while viewer.features.is_empty() or viewer._gi_preparing:await process_frame
	root.add_child(InputGuard.new());viewer.ui.hide();viewer._navigation.enabled=false;await _settle(viewer)
	if viewer._flow:viewer._flow_pause.button_pressed=true
	var before:Dictionary=viewer._flow.summary() if viewer._flow else {};var hashes:Array=_hashes(viewer._flow.field) if viewer._flow else []
	var field_id:int=viewer._flow.get_instance_id() if viewer._flow else 0
	var geometry:Dictionary=viewer._inspect(viewer.imported);var palette:Array=viewer.cable_materials.duplicate(true)
	var checks:Dictionary={"actual_renderer":DisplayServer.get_name()!="headless","default_off":viewer.camera.attributes==null and viewer._focus_mode=="off"};var records:Array=[];var changes:Array=[]
	for quality:String in ["normal","high"]:
		var q:int=1 if quality=="high" else 0;viewer._quality_options.select(q);viewer._quality_options.item_selected.emit(q);await _settle(viewer)
		for view:String in (["service-row"] if quick else ["service-row","rack-front"]):
			var pose:Dictionary=viewer._initial_camera.duplicate(true);pose.merge(viewer.manifest.review.views[view],true);viewer._apply_camera(pose);await _settle(viewer)
			var camera:Dictionary=viewer._camera_record();var lights:Array=viewer._resolved_lights.duplicate(true);var captures:int=viewer._reflections.captures_started;var gi:Dictionary=viewer._gi_record.duplicate(true);var pictures:Array=[]
			for mode:int in [0,1,0]:
				viewer._focus_options.select(mode);viewer._focus_options.item_selected.emit(mode);await _frames(32)
				var timing:Dictionary=await _sample() if not quick and view=="service-row" else {}
				var tag:String=quality+"-"+view+"-"+("off" if mode==0 else "target")+str(pictures.size())
				var image:Image=root.get_texture().get_image();image.save_png(output.path_join(tag+".png"));pictures.append(image)
				checks[tag+"_geometry"]=viewer._inspect(viewer.imported)==geometry
				checks[tag+"_pose"]=viewer._camera_record()==camera
				checks[tag+"_lighting"]=viewer._resolved_lights==lights and viewer._gi_record==gi and viewer._reflections.captures_started==captures
				checks[tag+"_effective"]=viewer._focus.enabled()==(mode==1 and RenderingServer.get_current_rendering_method()=="forward_plus")
				records.append({"tag":tag,"focus":viewer._focus.summary(),"timing":timing});print(JSON.stringify(records.back()))
			var delta:Dictionary=pictures[0].compute_image_metrics(pictures[1],true);var noise:Dictionary=pictures[0].compute_image_metrics(pictures[2],true)
			changes.append({"quality":quality,"view":view,"focus_delta":delta,"off_repeat":noise})
			if RenderingServer.get_current_rendering_method()=="forward_plus":
				if view=="service-row":checks[quality+"_background_effect"]=delta.root_mean_squared>maxf(.15,float(noise.root_mean_squared)*1.15)
				else:checks[quality+"_close_inspection_sharp"]=delta.root_mean_squared<=maxf(.1,float(noise.root_mean_squared)*1.5+.03)
			else:checks[quality+"_fallback_pixels"]=delta.root_mean_squared<=float(noise.root_mean_squared)+.02
	viewer._focus_options.select(2);viewer._focus_options.item_selected.emit(2);viewer._focus_distance_control.value=1.1;viewer._focus_strength_control.value=.04
	await _frames(2);viewer._quality_options.select(0);viewer._quality_options.item_selected.emit(0);await _settle(viewer)
	checks.manual_survives_quality=viewer._focus_mode=="manual" and absf(viewer._focus.manual_distance-1.1)<.000001 and absf(viewer._focus.strength-.04)<.000001
	checks.palette_unchanged=viewer.cable_materials==palette
	var after:Dictionary={}
	if viewer._flow:
		after=viewer._flow.summary();checks.field_object=viewer._flow.get_instance_id()==field_id;checks.field_arrays=_hashes(viewer._flow.field)==hashes
		checks.field_preserved=after.paused and after.elapsed_seconds==before.elapsed_seconds and after.count==before.count and after.input_sha256==before.input_sha256 and after.field_sha256==before.field_sha256
		if after.has("diagnostic_readbacks"):checks.zero_readbacks=after.diagnostic_readbacks==0
	viewer._focus_options.select(0);viewer._focus_options.item_selected.emit(0);checks.off_unbinds_attributes=viewer.camera.attributes==null
	var passed:bool=checks.values().all(func(v:bool)->bool:return v)
	var report:Dictionary={"passed":passed,"checks":checks,"records":records,"image_changes":changes,"source_sha256":viewer.manifest.scene.sha256,"geometry":geometry,"field_before":before,"field_after":after,"field_array_hashes":hashes,"renderer":RenderingServer.get_current_rendering_method(),"adapter":RenderingServer.get_video_adapter_name()}
	var file:=FileAccess.open(output.path_join("focus-controls.json"),FileAccess.WRITE);file.store_string(JSON.stringify(report,"\t"));file.close();print(JSON.stringify({"passed":passed,"checks":checks,"output":output}))
	viewer.free();await _frames(4);quit(0 if passed else 1)
