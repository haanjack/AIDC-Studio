extends SceneTree
const Viewer=preload("res://scripts/fidelity_viewer.gd")
var output:String=""
class InputGuard extends Node:
	func _input(_event:InputEvent)->void:get_viewport().set_input_as_handled()
func _initialize()->void:
	for arg:String in OS.get_cmdline_user_args():
		if arg.begins_with("--output="):output=arg.trim_prefix("--output=")
	call_deferred("_run")
func _frames(n:int)->void:
	for i:int in n:await RenderingServer.frame_post_draw
func _run()->void:
	DirAccess.make_dir_recursive_absolute(output)
	var viewer:=Viewer.new();root.add_child(viewer)
	while viewer.features.is_empty() or viewer._gi_preparing:await process_frame
	root.add_child(InputGuard.new());viewer.ui.hide()
	if viewer._flow:viewer._flow_pause.button_pressed=true
	var flow_id:int=viewer._flow.get_instance_id() if viewer._flow else 0
	var flow_before:Dictionary=viewer._flow.summary() if viewer._flow else {}
	var geometry:Dictionary=viewer._inspect(viewer.imported)
	var checks:Dictionary={"actual_renderer":DisplayServer.get_name()!="headless","lod_prepared":viewer.statistics.lod.lod_surfaces>0}
	var records:Array=[];var lower:bool=false
	for quality:String in ["normal","high"]:
		viewer._quality_options.select(1 if quality=="high" else 0);viewer._quality_options.item_selected.emit(1 if quality=="high" else 0)
		while viewer._gi_preparing:await process_frame
		for view:String in ["service-row","rack-front","rack-rear","gpu-aisle"]:
			if not viewer.manifest.review.views.has(view):continue
			var pose:Dictionary=viewer._initial_camera.duplicate(true);pose.merge(viewer.manifest.review.views[view],true);viewer._apply_camera(pose)
			await _frames(32)
			var pictures:Array=[];var counts:Array=[]
			for mode:String in ["full","adaptive","full"]:
				var index:int=1 if mode=="full" else 0
				viewer._lod_options.select(index);viewer._lod_options.item_selected.emit(index);await _frames(32)
				checks[quality+"_"+view+"_"+mode+str(pictures.size()+1)]=viewer._mesh_lod_mode==mode and root.mesh_lod_threshold==(0.0 if mode=="full" else (1.0 if quality=="high" else 2.0)) and viewer._inspect(viewer.imported)==geometry
				var image:Image=root.get_texture().get_image();pictures.append(image)
				image.save_png(output.path_join(quality+"-"+view+"-"+mode+str(pictures.size())+".png"))
				counts.append(Performance.get_monitor(Performance.RENDER_TOTAL_PRIMITIVES_IN_FRAME))
			var delta:Dictionary=pictures[0].compute_image_metrics(pictures[1],true)
			var noise:Dictionary=pictures[0].compute_image_metrics(pictures[2],true)
			lower=lower or counts[1]<counts[0]*.8
			records.append({"quality":quality,"view":view,"primitives":counts,"adaptive_delta":{"mean":delta.mean,"rms":delta.root_mean_squared,"max":delta.max},"full_repeat_delta":{"mean":noise.mean,"rms":noise.root_mean_squared,"max":noise.max}})
			pictures.clear()
	checks.rendered_work_reduced=lower
	var flow_after:Dictionary={}
	if viewer._flow:
		flow_after=viewer._flow.summary()
		checks.field_object_preserved=viewer._flow.get_instance_id()==flow_id
		checks.resident_gpu_field=flow_after.get("gpu_ready",false) and flow_after.execution=="GPU compute + resident state textures"
		checks.paused_field_preserved=flow_after.input_sha256==flow_before.input_sha256 and flow_after.field_sha256==flow_before.field_sha256 and flow_after.count==flow_before.count and flow_after.elapsed_seconds==flow_before.elapsed_seconds and flow_after.paused and flow_after.get("diagnostic_readbacks",-1)==0
	var passed:bool=checks.values().all(func(v:bool)->bool:return v)
	var report:Dictionary={"passed":passed,"checks":checks,"records":records,"source_sha256":viewer.manifest.scene.sha256,"geometry":geometry,"lod":viewer.statistics.lod,"adapter":RenderingServer.get_video_adapter_name(),"field_included":viewer._flow!=null,"field_before":flow_before,"field_after":flow_after,"pixel_acceptance":"inspect captured near/detail views; temporal noise recorded independently"}
	var file:=FileAccess.open(output.path_join("lod-controls.json"),FileAccess.WRITE);file.store_string(JSON.stringify(report,"\t"));file.close();print(JSON.stringify(report))
	viewer.free()
	for i:int in 4:await process_frame
	quit(0 if passed else 1)
