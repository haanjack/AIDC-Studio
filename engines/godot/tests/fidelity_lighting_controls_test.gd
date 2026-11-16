extends SceneTree
const Viewer=preload("res://scripts/fidelity_viewer.gd")
var output:String=""
var review_voxel:bool=false
func _initialize()->void:
	for arg:String in OS.get_cmdline_user_args():
		if arg.begins_with("--output="):output=arg.trim_prefix("--output=")
		if arg=="--review-voxel":review_voxel=true
	call_deferred("_run")
func _frames(n:int)->void:
	for i:int in n:await RenderingServer.frame_post_draw
func _settled(viewer:Node3D)->void:
	while viewer.features.is_empty() or viewer._gi_preparing:await process_frame
	await _frames(2)
	while viewer._reflections.busy():await _frames(1)
func _hashes(viewer:Node3D)->Array:
	if not viewer._flow:return []
	var f:RefCounted=viewer._flow.field;var result:Array=[]
	for bytes:PackedByteArray in [f.temperature.to_byte_array(),f.velocity.to_byte_array(),f.solid,f.faces[0],f.faces[1],f.faces[2]]:
		var h:=HashingContext.new();h.start(HashingContext.HASH_SHA256);h.update(bytes);result.append(h.finish().hex_encode())
	return result
func _choose(viewer:Node3D,mode:String)->void:
	var index:int=viewer.LIGHT_MODELS.find(mode);viewer._light_model_options.select(index);viewer._light_model_options.item_selected.emit(index)
	await _settled(viewer)
func _run()->void:
	DirAccess.make_dir_recursive_absolute(output);var viewer:=Viewer.new();root.add_child(viewer);await _settled(viewer)
	viewer.ui.hide();viewer._navigation.enabled=false
	if viewer._flow:viewer._flow.paused=true
	var advanced:bool=RenderingServer.get_current_rendering_method()=="forward_plus" and ClassDB.class_exists("AreaLight3D")
	var initial:Dictionary={"requested":viewer._light_model_requested,"effective":viewer._active_light_model,"fallback":viewer.features.light_model_fallback,"widget_selection":viewer._light_model_options.selected}
	var geometry:Dictionary=viewer._inspect(viewer.imported);var pose:Dictionary=viewer._camera_record();var palette:Array=viewer.cable_materials.duplicate(true);var field:Array=_hashes(viewer)
	var count:int=viewer._flow.count if viewer._flow else 0;var flow_id:int=viewer._flow.get_instance_id() if viewer._flow else 0
	var checks:Dictionary={"actual_backend":DisplayServer.get_name()!="headless","area_capability":viewer._light_model_options.is_item_disabled(2)==not advanced,"initial_request_visible":viewer._light_model_options.selected==viewer.LIGHT_MODELS.find(viewer._light_model_requested)}
	if initial.requested=="area" and not advanced:checks.initial_fallback=initial.fallback and initial.effective=="spot"
	var records:Array=[]
	for quality:String in ["normal","high"]:
		viewer._quality_options.select(1 if quality=="high" else 0);viewer._quality_options.item_selected.emit(1 if quality=="high" else 0);await _settled(viewer)
		for mode:String in ["auto","spot","area","spot","auto"]:
			await _choose(viewer,mode)
			var prefix:String=quality+"/"+mode+"/"+str(records.size());var expected_area:bool=advanced and (mode=="area" or mode=="auto" and quality=="high")
			var wanted_area:int=viewer._light_specs.filter(func(s:Dictionary)->bool:return s.has("widthM") and s.has("depthM")).size() if expected_area else 0
			checks[prefix+"resolved"]=int(viewer.features.area_lights)==wanted_area and viewer._active_light_model==("area" if expected_area else "spot")
			checks[prefix+"request"]=viewer.features.light_model_requested==mode and viewer._light_model_requested==mode
			checks[prefix+"gi"]=viewer._gi_requested=="auto" and viewer.environment.sdfgi_enabled==(advanced and quality=="high")
			checks[prefix+"fallback"]=viewer.features.light_model_fallback==(mode=="area" and wanted_area==0)
			checks[prefix+"geometry"]=viewer._inspect(viewer.imported)==geometry and viewer._camera_record()==pose and viewer.cable_materials==palette
			checks[prefix+"field"]=_hashes(viewer)==field and (not viewer._flow or viewer._flow.count==count and viewer._flow.get_instance_id()==flow_id)
			var record:Dictionary={"profile":quality,"requested":mode,"effective":viewer._active_light_model,"features":viewer.features.duplicate(true),"lights":viewer._resolved_lights.duplicate(true)}
			if mode in ["spot","area"] and records.size()%5 in [1,2]:
				await _frames(24);var image:String=quality+"-"+mode+".png";checks[prefix+"image"]=root.get_texture().get_image().save_png(output.path_join(image))==OK;record.image=image
			records.append(record)
	# Explicit mode survives a profile change instead of silently returning to automatic.
	await _choose(viewer,"spot");viewer._quality_options.item_selected.emit(0);await _settled(viewer);viewer._quality_options.item_selected.emit(1);await _settled(viewer)
	checks.manual_profile_retention=viewer._light_model_requested=="spot" and viewer.features.area_lights==0 and viewer._light_model_options.selected==1
	if review_voxel and advanced:
		viewer._gi_options.select(3);viewer._gi_options.item_selected.emit(3);checks.locked_during_bake=viewer._light_model_options.disabled;await _settled(viewer)
		var spot_key:String=viewer._gi_record.key;var spot_sha:String=viewer._gi_record.resource_sha256
		checks.spot_voxel_baked=viewer._gi_record.state=="baked" and viewer._voxel.visible and not viewer.environment.sdfgi_enabled
		await _choose(viewer,"area");var area_key:String=viewer._gi_record.key
		checks.area_voxel_distinct=area_key!=spot_key and viewer._gi_record.state=="baked" and viewer._voxel.visible
		await _choose(viewer,"spot");checks.returned_spot_cache=viewer._gi_record.state=="hit" and viewer._gi_record.key==spot_key and viewer._gi_record.resource_sha256==spot_sha
		checks.voxel_choice_retained=viewer._gi_requested=="voxel" and not viewer.environment.sdfgi_enabled
	viewer._capture_path=output.path_join("capture-guard.png");await viewer._set_profile(viewer.profile)
	var request:String=viewer._light_model_requested;viewer._request_light_model("auto");await _settled(viewer)
	checks.capture_locked=viewer._light_model_options.disabled and viewer._light_model_requested==request
	viewer._capture_path="";await viewer._set_profile(viewer.profile)
	checks.capture_unlocked=not viewer._light_model_options.disabled
	viewer._gi_preparing=true;viewer._request_light_model("auto");checks.busy_guard=viewer._light_model_requested==request;viewer._gi_preparing=false
	viewer._request_light_model("invalid");checks.invalid_guard=viewer._light_model_requested==request
	checks.final_geometry=viewer._inspect(viewer.imported)==geometry and viewer._camera_record()==pose and viewer.cable_materials==palette
	checks.final_field=_hashes(viewer)==field and (not viewer._flow or viewer._flow.count==count and viewer._flow.get_instance_id()==flow_id)
	var passed:bool=checks.values().all(func(v:bool)->bool:return v)
	var report:Dictionary={"passed":passed,"source_sha256":viewer.manifest.scene.sha256,"adapter":RenderingServer.get_video_adapter_name(),"renderer":RenderingServer.get_current_rendering_method(),"checks":checks,"initial":initial,"records":records,"geometry":geometry,"camera":pose,"field_hashes":field,"voxel_reviewed":review_voxel and advanced}
	var file:=FileAccess.open(output.path_join("lighting-controls.json"),FileAccess.WRITE);file.store_string(JSON.stringify(report,"\t"));file.close();print(JSON.stringify({"passed":passed,"checks":checks.size(),"output":output,"failed":checks.keys().filter(func(k:String)->bool:return not checks[k])}))
	viewer.free();await _frames(4);quit(0 if passed else 1)
