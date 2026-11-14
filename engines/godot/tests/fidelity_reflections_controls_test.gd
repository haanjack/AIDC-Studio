extends SceneTree
const Viewer=preload("res://scripts/fidelity_viewer.gd")
const Analysis=preload("res://scripts/fidelity_analysis.gd")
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
func _settle(viewer:Node3D)->Dictionary:
	var started:int=Time.get_ticks_usec();var last:int=started;var maximum:float=0;var frames:int=0
	await _frames(1)
	while viewer._gi_preparing or viewer._reflections.busy():
		await _frames(1);var now:int=Time.get_ticks_usec();maximum=maxf(maximum,float(now-last)/1000.0);last=now;frames+=1
	return {"elapsed_ms":float(Time.get_ticks_usec()-started)/1000.0,"max_observed_frame_ms":maximum,"frames":frames}
func _arrays(field:RefCounted)->Array:
	var hashes:Array=[]
	for bytes:PackedByteArray in [field.temperature.to_byte_array(),field.velocity.to_byte_array(),field.solid,field.faces[0],field.faces[1],field.faces[2]]:
		var hash:=HashingContext.new();hash.start(HashingContext.HASH_SHA256);hash.update(bytes);hashes.append(hash.finish().hex_encode())
	return hashes
func _sample()->Dictionary:
	await _frames(48)
	var started:int=Time.get_ticks_usec();var last:int=started;var times:Array=[];var gpu:float=0
	while times.size()<90 or Time.get_ticks_usec()-started<2_000_000:
		await _frames(1);var now:int=Time.get_ticks_usec();times.append(float(now-last)/1000.0);last=now
		gpu+=RenderingServer.viewport_get_measured_render_time_gpu(root.get_viewport_rid())
	var sorted:Array=times.duplicate();sorted.sort()
	return {"samples":times.size(),"frame_mean_ms":times.reduce(func(a:float,b:float)->float:return a+b)/times.size(),"frame_p95_ms":sorted[int(sorted.size()*.95)],"gpu_mean_ms":gpu/times.size(),"draw_calls":Performance.get_monitor(Performance.RENDER_TOTAL_DRAW_CALLS_IN_FRAME),"primitives":Performance.get_monitor(Performance.RENDER_TOTAL_PRIMITIVES_IN_FRAME)}
func _run()->void:
	DirAccess.make_dir_recursive_absolute(output)
	var viewer:=Viewer.new();root.add_child(viewer)
	while viewer.features.is_empty() or viewer._gi_preparing:await process_frame
	root.add_child(InputGuard.new());viewer.ui.hide();viewer._navigation.enabled=false
	await _settle(viewer)
	if viewer._flow:viewer._flow_pause.button_pressed=true
	var flow_id:int=viewer._flow.get_instance_id() if viewer._flow else 0
	var flow_before:Dictionary=viewer._flow.summary() if viewer._flow else {}
	var hashes:Array=_arrays(viewer._flow.field) if viewer._flow else []
	var geometry:Dictionary=viewer._inspect(viewer.imported)
	var checks:Dictionary={"actual_renderer":DisplayServer.get_name()!="headless","layout_regions_present":viewer._reflections.summary().candidates>0}
	var records:Array=[];var pixels:Array=[];var changed:bool=false
	for quality:String in ["normal","high"]:
		var q:int=1 if quality=="high" else 0;viewer._quality_options.select(q);viewer._quality_options.item_selected.emit(q);await _settle(viewer)
		for view:String in (["service-row"] if quick else ["service-row","gpu-aisle"]):
			if not viewer.manifest.review.views.has(view):continue
			var pose:Dictionary=viewer._initial_camera.duplicate(true);pose.merge(viewer.manifest.review.views[view],true);viewer._apply_camera(pose)
			var images:Array=[]
			for index:int in [1,0,1]:
				viewer._reflection_options.select(index);viewer._reflection_options.item_selected.emit(index)
				var preparation:Dictionary=await _settle(viewer)
				var timing:Dictionary={}
				if not quick:timing=await _sample()
				else:await _frames(32)
				var info:Dictionary=viewer._reflections.summary();var tag:String=quality+"-"+view+"-"+("hall" if index==1 else "local")+str(images.size())
				var image:Image=root.get_texture().get_image();image.save_png(output.path_join(tag+".png"));images.append(image)
				var camera:Dictionary=viewer._camera_record()
				checks[tag+"_geometry"]=viewer._inspect(viewer.imported)==geometry
				checks[tag+"_pose"]=Vector3(camera.position[0],camera.position[1],camera.position[2]).distance_to(Vector3(pose.position[0],pose.position[1],pose.position[2]))<.00001 and absf(float(camera.vertical_fov_deg)-float(pose.verticalFovDeg))<.00001
				checks[tag+"_budget"]=info.pending==0 and info.active<=info.budget and ((index==1 and info.active==0) or (index==0 and info.active>0))
				checks[tag+"_isolation"]=viewer._reflections._active.values().all(func(p:ReflectionProbe)->bool:return p.cull_mask==Analysis.PHYSICAL_MASK and p.update_mode==ReflectionProbe.UPDATE_ONCE and p.mesh_lod_threshold==root.mesh_lod_threshold)
				var captures:int=viewer._reflections.captures_started;await _frames(16);checks[tag+"_static"]=captures==viewer._reflections.captures_started
				records.append({"tag":tag,"timing":timing,"preparation":preparation,"reflections":info,"camera":camera})
				print(JSON.stringify({"tag":tag,"timing":timing,"preparation":preparation,"active":info.active}))
			var delta:Dictionary=images[0].compute_image_metrics(images[1],true);var noise:Dictionary=images[0].compute_image_metrics(images[2],true)
			changed=changed or delta.root_mean_squared>maxf(.2,float(noise.root_mean_squared)*1.2)
			pixels.append({"quality":quality,"view":view,"local_delta":delta,"hall_repeat":noise})
	checks.visible_change_above_repeat=changed
	viewer._reflection_options.select(0);viewer._reflection_options.item_selected.emit(0);await _settle(viewer)
	var movement:Array=[]
	for name_:String in viewer.manifest.review.views:
		var pose:Dictionary=viewer._initial_camera.duplicate(true);pose.merge(viewer.manifest.review.views[name_],true);viewer._apply_camera(pose)
		await _frames(24);var preparation:Dictionary=await _settle(viewer);movement.append({"view":name_,"reflections":viewer._reflections.summary(),"preparation":preparation})
	checks.movement_bounded=movement.all(func(record:Dictionary)->bool:return record.reflections.active<=record.reflections.budget and record.reflections.pending==0)
	viewer._lod_options.select(1);viewer._lod_options.item_selected.emit(1);await _settle(viewer)
	checks.full_detail_applies_to_probes=viewer._reflection.mesh_lod_threshold==0 and viewer._reflections._active.values().all(func(p:ReflectionProbe)->bool:return p.mesh_lod_threshold==0)
	checks.final_geometry=viewer._inspect(viewer.imported)==geometry
	var flow_after:Dictionary={}
	if viewer._flow:
		flow_after=viewer._flow.summary()
		checks.field_object_preserved=viewer._flow.get_instance_id()==flow_id
		checks.field_arrays_preserved=_arrays(viewer._flow.field)==hashes
		checks.paused_field_preserved=flow_after.paused and flow_after.elapsed_seconds==flow_before.elapsed_seconds and flow_after.count==flow_before.count and flow_after.input_sha256==flow_before.input_sha256 and flow_after.field_sha256==flow_before.field_sha256
		if flow_after.has("diagnostic_readbacks"):checks.zero_diagnostic_readbacks=flow_after.diagnostic_readbacks==0
	var passed:bool=checks.values().all(func(value:bool)->bool:return value)
	var report:Dictionary={"passed":passed,"checks":checks,"records":records,"pixels":pixels,"movement":movement,"source_sha256":viewer.manifest.scene.sha256,"reflection_volumes":viewer.manifest.reflections,"geometry":geometry,"field_before":flow_before,"field_after":flow_after,"field_array_hashes":hashes,"adapter":RenderingServer.get_video_adapter_name(),"renderer":RenderingServer.get_current_rendering_method(),"width":root.get_texture().get_width(),"height":root.get_texture().get_height()}
	var file:=FileAccess.open(output.path_join("reflection-controls.json"),FileAccess.WRITE);file.store_string(JSON.stringify(report,"\t"));file.close();print(JSON.stringify({"passed":passed,"checks":checks,"output":output}))
	viewer.free();await _frames(4);quit(0 if passed else 1)
