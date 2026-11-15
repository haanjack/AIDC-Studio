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
func _settle(viewer:Node3D)->void:
	await _frames(1)
	for i:int in 600:
		if not viewer._gi_preparing and not viewer._reflections.busy():break
		await _frames(1)
	await _frames(32)
func _hashes(field:RefCounted)->Array:
	var hashes:Array=[]
	for bytes:PackedByteArray in [field.temperature.to_byte_array(),field.velocity.to_byte_array(),field.solid,field.faces[0],field.faces[1],field.faces[2]]:
		var h:=HashingContext.new();h.start(HashingContext.HASH_SHA256);h.update(bytes);hashes.append(h.finish().hex_encode())
	return hashes
func _choose(viewer:Node3D,index:int)->void:
	viewer._aa_options.select(index)
	if viewer._aa_options.is_item_disabled(index):
		# Replay a previously requested/CLI temporal choice on an unsupported renderer.
		viewer._aa_mode=["auto","off","msaa2","msaa4","taa","fsr2"][index];viewer._apply_antialiasing()
	else:viewer._aa_options.item_selected.emit(index)
	await _frames(24)
func _run()->void:
	DirAccess.make_dir_recursive_absolute(output);var viewer:=Viewer.new();root.add_child(viewer)
	while viewer.features.is_empty() or viewer._gi_preparing:await process_frame
	root.add_child(InputGuard.new());viewer.ui.hide();viewer._navigation.enabled=false;await _settle(viewer)
	if viewer._flow:viewer._flow_pause.button_pressed=true
	var before:Dictionary=viewer._flow.summary() if viewer._flow else {};var hashes:Array=_hashes(viewer._flow.field) if viewer._flow else []
	var field_id:int=viewer._flow.get_instance_id() if viewer._flow else 0;var geometry:Dictionary=viewer._inspect(viewer.imported)
	var palette:Array=viewer.cable_materials.duplicate(true);var camera:Dictionary=viewer._camera_record();var advanced:bool=RenderingServer.get_current_rendering_method()=="forward_plus"
	var checks:Dictionary={"actual_renderer":DisplayServer.get_name()!="headless","automatic_start":viewer._aa_mode=="auto","temporal_options_capability":viewer._aa_options.is_item_disabled(4)==not advanced and viewer._aa_options.is_item_disabled(5)==not advanced}
	var records:Array=[]
	for quality:String in ["normal","high"]:
		var q:int=1 if quality=="high" else 0;viewer._quality_options.select(q);viewer._quality_options.item_selected.emit(q);await _settle(viewer)
		var lights:Array=viewer._resolved_lights.duplicate(true);var gi:Dictionary=viewer._gi_record.duplicate(true);var captures:int=viewer._reflections.captures_started
		for index:int in 6:
			await _choose(viewer,index)
			var requested:String=["auto","off","msaa2","msaa4","taa","fsr2"][index]
			var expected:String=("msaa4" if advanced and quality=="high" else "msaa2") if index==0 else requested
			if not advanced and requested in ["taa","fsr2"]:expected="msaa2"
			var tag:String=quality+"-"+requested
			checks[tag+"_effective"]=viewer._aa_record.effective==expected and root.use_taa==(expected=="taa") and root.msaa_3d==({"msaa2":1,"msaa4":2}.get(expected,0)) and root.scaling_3d_mode==(2 if expected=="fsr2" else 0)
			checks[tag+"_request"]=viewer._aa_mode==requested and viewer._aa_record.requested==requested
			checks[tag+"_geometry_pose"]=viewer._inspect(viewer.imported)==geometry and viewer._camera_record()==camera
			checks[tag+"_lighting"]=viewer._resolved_lights==lights and viewer._gi_record==gi and viewer._reflections.captures_started==captures
			checks[tag+"_fallback"]=viewer._aa_record.fallback==(not advanced and requested in ["taa","fsr2"])
			if index in [0,4,5]:root.get_texture().get_image().save_png(output.path_join(tag+".png"))
			records.append({"tag":tag,"aa":viewer._aa_record.duplicate(true)})
	await _choose(viewer,5)
	for index:int in [0,1,2,3,2]:
		var scale:float=[.5,.75,1.0,1.25][index];viewer._scale_options.select(index);viewer._scale_options.item_selected.emit(index);await _frames(24)
		var expected:String="fsr2" if advanced and scale<=1 else "msaa4" if advanced else "msaa2"
		var tag:String="scale-"+str(scale)
		checks[tag+"_effective"]=viewer._aa_record.effective==expected and root.scaling_3d_mode==(2 if expected=="fsr2" else 0)
		checks[tag+"_scale_request"]=absf(root.scaling_3d_scale-scale)<.000001 and absf(viewer._render_scale-scale)<.000001 and viewer._aa_mode=="fsr2"
		checks[tag+"_fallback"]=viewer._aa_record.fallback==(not advanced or scale>1)
		records.append({"tag":tag,"aa":viewer._aa_record.duplicate(true)})
	for index:int in [0,1]:
		viewer._quality_options.select(index);viewer._quality_options.item_selected.emit(index);await _settle(viewer)
		checks["manual_retained_"+str(index)]=viewer._aa_mode=="fsr2" and viewer._aa_options.selected==5 and viewer._aa_record.effective==("fsr2" if advanced else "msaa2")
	checks.palette_unchanged=viewer.cable_materials==palette;checks.geometry_unchanged=viewer._inspect(viewer.imported)==geometry;checks.pose_unchanged=viewer._camera_record()==camera
	var after:Dictionary={}
	if viewer._flow:
		after=viewer._flow.summary();checks.field_object=viewer._flow.get_instance_id()==field_id;checks.field_arrays=_hashes(viewer._flow.field)==hashes
		checks.field_preserved=after.paused and after.elapsed_seconds==before.elapsed_seconds and after.count==before.count and after.input_sha256==before.input_sha256 and after.field_sha256==before.field_sha256
		if after.has("diagnostic_readbacks"):checks.zero_field_diagnostic_readbacks=after.diagnostic_readbacks==0
	await _choose(viewer,0);viewer.ui.show();viewer._aa_options.grab_focus()
	var parent:Node=viewer._aa_options.get_parent()
	while parent!=null:
		if parent is ScrollContainer:parent.ensure_control_visible(viewer._aa_options);break
		parent=parent.get_parent()
	await _frames(2);root.get_texture().get_image().save_png(output.path_join("native-controls.png"))
	var passed:bool=checks.values().all(func(v:bool)->bool:return v)
	var report:Dictionary={"passed":passed,"checks":checks,"records":records,"source_sha256":viewer.manifest.scene.sha256,"geometry":geometry,"field_before":before,"field_after":after,"field_hashes":hashes,"renderer":RenderingServer.get_current_rendering_method(),"adapter":RenderingServer.get_video_adapter_name()}
	var file:=FileAccess.open(output.path_join("antialiasing-controls.json"),FileAccess.WRITE);file.store_string(JSON.stringify(report,"\t"));file.close();print(JSON.stringify({"passed":passed,"checks":checks.size(),"output":output}));viewer.free();await _frames(4);quit(0 if passed else 2)
