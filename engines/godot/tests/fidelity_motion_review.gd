extends SceneTree
## Controlled, collision-checked camera sweep with lossless post-draw capture.
## This is an animated quality comparison, not a real-time FPS measurement or WASD recording.
const Viewer=preload("res://scripts/fidelity_viewer.gd")
const Contract=preload("res://scripts/fidelity_contract.gd")
var output:String=""
var fps:int=30
var raw_format:String="rgba"
var review_aa:String="current"
class InputGuard extends Node:
	func _input(_event:InputEvent)->void:get_viewport().set_input_as_handled()
func _initialize()->void:
	for arg:String in OS.get_cmdline_user_args():
		if arg.begins_with("--output="):output=arg.trim_prefix("--output=")
		if arg.begins_with("--clip-fps="):fps=arg.trim_prefix("--clip-fps=").to_int()
		if arg.begins_with("--raw-format="):raw_format=arg.trim_prefix("--raw-format=")
		if arg.begins_with("--review-aa="):review_aa=arg.trim_prefix("--review-aa=")
	call_deferred("_run")
func _frames(n:int)->void:
	for i:int in n:await RenderingServer.frame_post_draw
func _array(v:Vector3)->Array:return [v.x,v.y,v.z]
func _hashes(field:RefCounted)->Array:
	var result:Array=[]
	for bytes:PackedByteArray in [field.temperature.to_byte_array(),field.velocity.to_byte_array(),field.solid,field.faces[0],field.faces[1],field.faces[2]]:
		var h:=HashingContext.new();h.start(HashingContext.HASH_SHA256);h.update(bytes);result.append(h.finish().hex_encode())
	return result
func _settle(viewer:Node3D)->bool:
	for i:int in 240:
		if not viewer._reflections.busy():return true
		await _frames(1)
	return not viewer._reflections.busy()
func _run()->void:
	DirAccess.make_dir_recursive_absolute(output);DirAccess.make_dir_recursive_absolute(output.path_join("witness"));DirAccess.make_dir_recursive_absolute(output.path_join("raw"))
	var viewer:=Viewer.new();root.add_child(viewer)
	while viewer.features.is_empty() or viewer._gi_preparing:await process_frame
	if review_aa!="current":
		viewer._aa_mode=review_aa;viewer._apply_antialiasing()
	root.add_child(InputGuard.new());viewer.ui.hide();var nav:Node3D=viewer._navigation;nav.enabled=false
	await physics_frame;await physics_frame
	if viewer._flow:viewer._flow_pause.button_pressed=true
	var source:String=viewer.manifest.scene.sha256;var geometry:Dictionary=viewer._inspect(viewer.imported);var palette:Array=viewer.cable_materials.duplicate(true)
	var hashes:Array=_hashes(viewer._flow.field) if viewer._flow else [];var field_id:int=viewer._flow.get_instance_id() if viewer._flow else 0
	var pose:Dictionary=viewer._initial_camera.duplicate(true);pose.merge(viewer.manifest.review.views["service-row"],true)
	var origin:Vector3=Contract.vector(pose.position);var forward:Vector3=(Contract.vector(pose.target)-origin).normalized()
	var right:Vector3=Vector3(forward.x,0,forward.z).normalized().cross(Vector3.UP)
	var start:Vector3=origin-right*1.4;var end:Vector3=origin+right*1.4;start.y=nav.room.position.y;end.y=nav.room.position.y
	var free:bool=not nav.reason and nav.player!=null
	for i:int in 81:free=free and nav._free_spawn(start.lerp(end,float(i)/80))
	var checks:Dictionary={"explicit_capture":not output.is_empty(),"actual_renderer":DisplayServer.get_name()!="headless","free_capsule_path":free,"camera_effects_off":viewer.camera.attributes==null and viewer._ambience.mode=="off","supported_fps":fps in [30,60],"supported_raw_format":raw_format in ["rgba","png"]}
	if not checks.values().all(func(v:bool)->bool:return v):push_error("Motion capture prerequisites failed: "+JSON.stringify(checks));quit(2);return
	pose.position=_array(start+Vector3.UP*1.7);pose.target=_array(start+Vector3.UP*1.7+forward*2);viewer._apply_camera(pose)
	viewer._reflections._elapsed=.35;await _frames(120)
	checks.initial_reflections_settled=await _settle(viewer)
	var per_leg:int=roundi(start.distance_to(end)/1.4*fps);var total:int=per_leg*4
	var selected:Array=[0,1,2,per_leg/2-1,per_leg/2,per_leg/2+1,per_leg-1,per_leg,per_leg+1,total/2,total]
	var png_frames:Array=selected.duplicate()
	for frame:int in selected:
		var adjacent:int=1 if frame==0 else frame-1
		if adjacent not in png_frames:png_frames.append(adjacent)
	var records:Array=[];var witnesses:Array=[];var png_references:Array=[];var fixed_delta:bool=true;var capture_start:int=Time.get_ticks_usec()
	var field_before:Dictionary=viewer._flow.summary() if viewer._flow else {}
	if viewer._flow:viewer._flow_pause.button_pressed=false
	for frame:int in range(total+1):
		var frame_start:int=Time.get_ticks_usec()
		var leg:int=mini(3,frame/per_leg);var t:float=float(frame-leg*per_leg)/per_leg
		var point:Vector3=start.lerp(end,t if leg%2==0 else 1-t)+Vector3.UP*1.7
		viewer.camera.global_position=point;viewer.camera.look_at(point+forward*2)
		await _frames(1)
		var post_draw:int=Time.get_ticks_usec()
		var delta:float=viewer.get_process_delta_time();fixed_delta=fixed_delta and absf(delta-1.0/fps)<.000001
		var camera:Dictionary=viewer._camera_record();var draw:int=Engine.get_frames_drawn()
		var image:Image=root.get_texture().get_image();var readback:int=Time.get_ticks_usec()
		if raw_format=="rgba":image.convert(Image.FORMAT_RGBA8)
		var payload:PackedByteArray=image.get_data() if raw_format=="rgba" else image.save_png_to_buffer();var packed:int=Time.get_ticks_usec()
		var name_:String="frame-%04d.%s"%[frame,raw_format];var file:=FileAccess.open(output.path_join("raw/"+name_),FileAccess.WRITE);file.store_buffer(payload);file.close()
		var h:=HashingContext.new();h.start(HashingContext.HASH_SHA256);h.update(payload);var digest:String=h.finish().hex_encode();var written:int=Time.get_ticks_usec()
		if frame in png_frames:
			var png:PackedByteArray=payload if raw_format=="png" else image.save_png_to_buffer();var png_name:String="witness/frame-%04d.png"%frame
			file=FileAccess.open(output.path_join(png_name),FileAccess.WRITE);file.store_buffer(png);file.close()
			h=HashingContext.new();h.start(HashingContext.HASH_SHA256);h.update(png)
			png_references.append({"frame":frame,"file":png_name,"sha256":h.finish().hex_encode()})
			if frame in selected:witnesses.append({"frame":frame,"engine_frame":draw,"image":png_name})
		records.append({"frame":frame,"engine_frame":draw,"delta":delta,"camera":camera,"reflections_busy":viewer._reflections.busy(),"file":"raw/"+name_,"sha256":digest,"bytes":payload.size(),"viewport_gpu_ms":RenderingServer.viewport_get_measured_render_time_gpu(root.get_viewport_rid()),"timing_ms":{"post_draw_wait":(post_draw-frame_start)/1000.0,"readback":(readback-post_draw)/1000.0,"pack":(packed-readback)/1000.0,"write_and_hash":(written-packed)/1000.0,"png_reference":(Time.get_ticks_usec()-written)/1000.0}})
		if frame%30==0:print("AIDC motion frame "+str(frame)+" / "+str(total))
	if viewer._flow:viewer._flow_pause.button_pressed=true
	var field_after:Dictionary=viewer._flow.summary() if viewer._flow else {};var capture_seconds:float=(Time.get_ticks_usec()-capture_start)/1000000.0
	checks.fixed_simulation_delta=fixed_delta;checks.geometry=viewer._inspect(viewer.imported)==geometry;checks.palette=viewer.cable_materials==palette
	if viewer._flow:
		checks.field_arrays=_hashes(viewer._flow.field)==hashes;checks.field_object=viewer._flow.get_instance_id()==field_id
		checks.field_playback=field_after.elapsed_seconds>field_before.elapsed_seconds and field_after.count==field_before.count
		if field_after.has("diagnostic_readbacks"):checks.zero_diagnostic_readbacks=field_after.diagnostic_readbacks==0
	# A settled matching pose provides a reference for the middle moving frame, without a history reset.
	var point:Vector3=start.lerp(end,.5)+Vector3.UP*1.7
	viewer.camera.global_position=point;viewer.camera.look_at(point+forward*2);viewer._reflections._elapsed=.35
	await _frames(128)
	checks.final_reflections_settled=await _settle(viewer)
	for i:int in 3:
		await _frames(1);root.get_texture().get_image().save_png(output.path_join("settled-%d.png"%i))
	var passed:bool=checks.values().all(func(v:bool)->bool:return v)
	var aa:Dictionary={"review_override":review_aa,"taa":root.use_taa,"msaa_3d":root.msaa_3d,"screen_space_aa":root.screen_space_aa,"scaling_mode":root.scaling_3d_mode,"fsr_sharpness":root.fsr_sharpness}
	var gpu_distinct:Dictionary={}
	for record:Dictionary in records:gpu_distinct[record.viewport_gpu_ms]=true
	var report:Dictionary={"passed":passed,"checks":checks,"schema":"aidc.motion-review/1","capture_method":"post-draw lossless frames at fixed simulation delta","raw_format":raw_format,"raw_layout":"top-down RGBA8 without mipmaps" if raw_format=="rgba" else "PNG","capture_seconds":capture_seconds,"png_references":png_references,"antialiasing":aa,"source_sha256":source,"geometry":geometry,"quality":viewer.profile,"render_scale":viewer._render_scale,"fps":fps,"frames":records,"witnesses":witnesses,"middle_frame":per_leg/2,"settled_camera":viewer._camera_record(),"path":{"start":_array(start),"end":_array(end),"eye_height_m":1.7,"speed_mps":1.4,"legs":4},"features":viewer.features,"field_before":field_before,"field_after":field_after,"field_hashes":hashes,"renderer":RenderingServer.get_current_rendering_method(),"adapter":RenderingServer.get_video_adapter_name(),"output_pixels":[root.get_texture().get_width(),root.get_texture().get_height()],"acceptance":"controlled offline camera path; fixed simulation FPS does not establish real-time performance; moving/settled differences can include temporal GI and AA"}
	report.gpu_timing={"valid":gpu_distinct.size()>1,"distinct_samples":gpu_distinct.size(),"scope":"Diagnostic viewport timestamps only; fixed-delta readback can yield stale values. Use uncaptured real-time traces for performance."}
	var file:=FileAccess.open(output.path_join("motion-review.json"),FileAccess.WRITE);file.store_string(JSON.stringify(report,"\t"));file.close();print(JSON.stringify({"passed":passed,"output":output}));viewer.free();await _frames(4);quit(0 if passed else 2)
