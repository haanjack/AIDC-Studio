extends SceneTree
## Native wall-frame trace through the production walking capsule. Includes reflection preparation.
const Viewer=preload("res://scripts/fidelity_viewer.gd")
const Contract=preload("res://scripts/fidelity_contract.gd")
var output:String=""
var quick:bool=false
var batch_cell_m:float=2.0
var live_field:bool=false
var review_aa:String="current"
class InputGuard extends Node:
	func _input(_event:InputEvent)->void:get_viewport().set_input_as_handled()
func _initialize()->void:
	for arg:String in OS.get_cmdline_user_args():
		if arg.begins_with("--output="):output=arg.trim_prefix("--output=")
		if arg=="--quick":quick=true
		if arg=="--live-field":live_field=true
		if arg.begins_with("--batch-cell-m="):batch_cell_m=arg.trim_prefix("--batch-cell-m=").to_float()
		if arg.begins_with("--review-aa="):review_aa=arg.trim_prefix("--review-aa=")
	call_deferred("_run")
func _frames(n:int)->void:
	for i:int in n:await RenderingServer.frame_post_draw
func _array(v:Vector3)->Array:return [v.x,v.y,v.z]
func _line_free(nav:Node3D,start:Vector3,end:Vector3)->bool:
	for step:int in range(ceili(start.distance_to(end)/.08)+1):
		if not nav._free_spawn(start.lerp(end,float(step)/maxi(1,ceili(start.distance_to(end)/.08)))):return false
	return true
func _routes(viewer:Node3D)->Array:
	var nav:Node3D=viewer._navigation;var routes:Array=[];var aisle:Dictionary={}
	for volume:Dictionary in viewer.manifest.reflections.volumes:
		if volume.kind=="aisle":aisle=volume;break
	if aisle.is_empty():return routes
	var center:Vector3=Contract.vector(aisle.center);center.y=nav.room.position.y
	var along:Vector3=Basis(Vector3.UP,float(aisle.rotationYRad))*Vector3.RIGHT
	var half:float=minf(1.3,float(aisle.size[0])/2-.55)
	var start:Vector3=center-along*half;var end:Vector3=center+along*half
	if half>.6 and _line_free(nav,start,end):routes.append({"id":"gpu-aisle","start":start,"end":end,"forward":along+Vector3.DOWN*.08,"fov":55.0,"legs":2 if quick else 4})
	# Seek an actual free level-floor side corridor, nearest the row's outside edge first.
	var candidates:Array=[];var edge:float=center.x-float(aisle.size[0])/2-.6
	for i:int in 24:
		var x:float=edge-i*.2
		if x>nav.room.position.x+.5:candidates.append(x)
	for x:float in candidates:
		start=Vector3(x,nav.room.position.y,nav.room.end.z-.65)
		end=Vector3(x,nav.room.position.y,maxf(nav.room.position.z+.65,start.z-(6.0 if quick else 16.0)))
		if start.distance_to(end)>=3 and _line_free(nav,start,end):
			routes.append({"id":"side-corridor","start":start,"end":end,"forward":Vector3(0,-.06,-1),"fov":60.0,"legs":2});break
	return routes
func _stats(values:Array,timing:bool=false)->Dictionary:
	if values.is_empty():return {}
	var sorted:Array=values.duplicate();sorted.sort();var sum:float=0;var over33:int=0;var over50:int=0;var over100:int=0
	for v:float in values:sum+=v;over33+=int(v>33.3333);over50+=int(v>50);over100+=int(v>100)
	var result:Dictionary={"samples":values.size(),"mean":sum/values.size(),"p50":sorted[floori((sorted.size()-1)*.5)],"p95":sorted[ceili((sorted.size()-1)*.95)],"p99":sorted[ceili((sorted.size()-1)*.99)],"max":sorted.back()}
	if timing:result.merge({"over_33ms":over33,"over_50ms":over50,"over_100ms":over100})
	return result
func _hashes(field:RefCounted)->Array:
	var result:Array=[]
	for bytes:PackedByteArray in [field.temperature.to_byte_array(),field.velocity.to_byte_array(),field.solid,field.faces[0],field.faces[1],field.faces[2]]:
		var h:=HashingContext.new();h.start(HashingContext.HASH_SHA256);h.update(bytes);result.append(h.finish().hex_encode())
	return result
func _run()->void:
	DirAccess.make_dir_recursive_absolute(output);var viewer:=Viewer.new();viewer._batch_cell_m=batch_cell_m;root.add_child(viewer)
	while viewer.features.is_empty() or viewer._gi_preparing:await process_frame
	if review_aa!="current":
		viewer._aa_mode=review_aa;viewer._apply_antialiasing()
	root.add_child(InputGuard.new());viewer.ui.hide();var nav:Node3D=viewer._navigation
	# Keep the production physics movement active; held keys are injected directly, no OS input.
	nav.set_process_input(false);nav.set_process_unhandled_input(false)
	await physics_frame;await physics_frame
	if viewer._flow:viewer._flow_pause.button_pressed=not live_field
	var before:Dictionary=viewer._flow.summary() if viewer._flow else {};var hashes:Array=_hashes(viewer._flow.field) if viewer._flow else []
	var field_id:int=viewer._flow.get_instance_id() if viewer._flow else 0
	var source:String=viewer.manifest.scene.sha256;var geometry:Dictionary=viewer._inspect(viewer.imported);var palette:Array=viewer.cable_materials.duplicate(true)
	var plans:Array=_routes(viewer);var checks:Dictionary={"actual_renderer":DisplayServer.get_name()!="headless","two_free_routes":plans.size()==2,"camera_effects_off":viewer.camera.attributes==null and viewer._ambience.mode=="off"};var records:Array=[]
	for plan:Dictionary in plans:
		var start:Vector3=plan.start;var end:Vector3=plan.end;var direction:Vector3=(end-start).normalized()
		var pose:Dictionary=viewer._initial_camera.duplicate(true);pose.position=_array(start+Vector3.UP*nav.EYE_HEIGHT);pose.target=_array(start+Vector3.UP*nav.EYE_HEIGHT+plan.forward*2);pose.verticalFovDeg=plan.fov
		viewer._apply_camera(pose);var entered:bool=nav.set_walk(true);checks[plan.id+"_entered"]=entered
		var began:int=Time.get_ticks_usec();var warm:int=0
		while warm<120 or Time.get_ticks_usec()-began<4_000_000 or viewer._reflections.busy():await _frames(1);warm+=1
		var trace:Array=[];var times:Array=[];var gpu:Array=[];var visible_draws:Array=[];var shadow_draws:Array=[];var visible_primitives:Array=[];var shadow_primitives:Array=[];var legs:Array=[]
		var captures:int=viewer._reflections.captures_started;var selection:int=viewer._reflections.selection_changes;var floor_clear:bool=true;var eye_level:bool=true
		for leg:int in int(plan.legs):
			var forward:bool=leg%2==0;var destination:Vector3=end if forward else start;var travel:Vector3=direction if forward else -direction
			nav._keys[KEY_W if forward else KEY_S]=true
			var leg_start:Vector3=nav.player.global_position;var leg_began:int=Time.get_ticks_usec();var last:int=leg_began;var samples:int=0
			while (destination-nav.player.global_position).dot(travel)>.04 and Time.get_ticks_usec()-leg_began<25_000_000:
				await _frames(1);var now:int=Time.get_ticks_usec();var ms:float=float(now-last)/1000.0;last=now;var viewport:RID=root.get_viewport_rid()
				var draw:int=RenderingServer.viewport_get_render_info(viewport,RenderingServer.VIEWPORT_RENDER_INFO_TYPE_VISIBLE,RenderingServer.VIEWPORT_RENDER_INFO_DRAW_CALLS_IN_FRAME)
				var shadow:int=RenderingServer.viewport_get_render_info(viewport,RenderingServer.VIEWPORT_RENDER_INFO_TYPE_SHADOW,RenderingServer.VIEWPORT_RENDER_INFO_DRAW_CALLS_IN_FRAME)
				var primitives:int=RenderingServer.viewport_get_render_info(viewport,RenderingServer.VIEWPORT_RENDER_INFO_TYPE_VISIBLE,RenderingServer.VIEWPORT_RENDER_INFO_PRIMITIVES_IN_FRAME)
				var shadow_tri:int=RenderingServer.viewport_get_render_info(viewport,RenderingServer.VIEWPORT_RENDER_INFO_TYPE_SHADOW,RenderingServer.VIEWPORT_RENDER_INFO_PRIMITIVES_IN_FRAME)
				var gpu_ms:float=RenderingServer.viewport_get_measured_render_time_gpu(viewport)
				times.append(ms);gpu.append(gpu_ms);visible_draws.append(draw);shadow_draws.append(shadow);visible_primitives.append(primitives);shadow_primitives.append(shadow_tri);samples+=1
				eye_level=eye_level and absf(viewer.camera.global_position.y-nav.room.position.y-1.7)<.0001
				trace.append({"leg":leg,"wall_ms":ms,"viewport_gpu_ms":gpu_ms,"position":_array(nav.player.global_position),"draw_calls":draw,"shadow_draw_calls":shadow,"primitives":primitives,"shadow_primitives":shadow_tri,"reflection_busy":viewer._reflections.busy(),"captures_started":viewer._reflections.captures_started})
			nav.release_controls();await physics_frame;await _frames(1)
			var arrived:bool=nav.player.global_position.distance_to(destination)<.25
			floor_clear=floor_clear and nav._free_spawn(nav.player.global_position)
			checks[plan.id+"_leg_%d_arrived"%leg]=arrived
			legs.append({"index":leg,"arrived":arrived,"samples":samples,"distance_m":leg_start.distance_to(nav.player.global_position),"end":_array(nav.player.global_position)})
			if not arrived:break
		nav.set_walk(false);checks[plan.id+"_clear_and_eye_level"]=floor_clear and eye_level
		var record:Dictionary={"id":plan.id,"start":_array(start),"end":_array(end),"legs":legs,"wall_ms":_stats(times,true),"viewport_gpu_ms":_stats(gpu,true),"visible_draws":_stats(visible_draws),"shadow_draws":_stats(shadow_draws),"visible_primitives":_stats(visible_primitives),"shadow_primitives":_stats(shadow_primitives),"captures_during_motion":viewer._reflections.captures_started-captures,"selection_changes_during_motion":viewer._reflections.selection_changes-selection,"trace":trace}
		records.append(record);print(JSON.stringify({"route":plan.id,"wall_ms":record.wall_ms,"captures":record.captures_during_motion,"arrived":legs.all(func(v:Dictionary)->bool:return v.arrived)}))
		# Replay metric checkpoints only after timing. Image readback/PNG encoding must not stall a measured leg.
		for checkpoint:int in 3:
			var point:Vector3=start.lerp(end,float(checkpoint)/2)+Vector3.UP*nav.EYE_HEIGHT
			pose.position=_array(point);pose.target=_array(point+plan.forward*2);viewer._apply_camera(pose)
			viewer._reflections._elapsed=.35
			await _frames(1)
			while viewer._reflections.busy():await _frames(1)
			await _frames(48);var image_name:String=plan.id+"-checkpoint-%d.png"%checkpoint
			root.get_texture().get_image().save_png(output.path_join(image_name))
			if not record.has("snapshots"):record.snapshots=[]
			record.snapshots.append({"image":image_name,"camera":viewer._camera_record()})
	checks.geometry=viewer._inspect(viewer.imported)==geometry;checks.palette=viewer.cable_materials==palette
	var after:Dictionary=viewer._flow.summary() if viewer._flow else {}
	if viewer._flow:
		checks.field_arrays=_hashes(viewer._flow.field)==hashes
		checks.field_state=after.count==before.count and after.field_sha256==before.field_sha256 and after.input_sha256==before.input_sha256
		checks.field_playback=(not after.paused and after.elapsed_seconds>before.elapsed_seconds) if live_field else (after.paused and after.elapsed_seconds==before.elapsed_seconds)
		checks.field_object=viewer._flow.get_instance_id()==field_id
		if after.has("diagnostic_readbacks"):checks.zero_diagnostic_readbacks=after.diagnostic_readbacks==0
	var passed:bool=checks.values().all(func(v:bool)->bool:return v)
	var report:Dictionary={"passed":passed,"checks":checks,"schema":"aidc.walk-performance/1","source_sha256":source,"geometry":geometry,"batching":viewer.statistics.batching,"quality":viewer.profile,"render_scale":viewer._render_scale,"features":viewer.features,"records":records,"field_before":before,"field_after":after,"field_hashes":hashes,"field_playback":"live" if live_field else "paused","renderer":RenderingServer.get_current_rendering_method(),"adapter":RenderingServer.get_video_adapter_name(),"output_pixels":[root.get_texture().get_width(),root.get_texture().get_height()],"measurement":"frame_post_draw wall intervals; includes moving reflection work and trace overhead; PNG writes excluded; viewport GPU time is not whole-process GPU time"}
	report.antialiasing={"review_override":review_aa,"taa":root.use_taa,"msaa_3d":root.msaa_3d,"scaling_mode":root.scaling_3d_mode,"fsr_sharpness":root.fsr_sharpness}
	var file:=FileAccess.open(output.path_join("walk-performance.json"),FileAccess.WRITE);file.store_string(JSON.stringify(report,"\t"));file.close();print(JSON.stringify({"passed":passed,"checks":checks,"output":output}));viewer.free();await _frames(4);quit(0 if passed else 1)
