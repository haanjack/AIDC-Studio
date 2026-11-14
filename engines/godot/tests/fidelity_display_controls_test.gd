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
func _arrays(field:RefCounted)->Array:
	var hashes:Array=[]
	for bytes:PackedByteArray in [field.temperature.to_byte_array(),field.velocity.to_byte_array(),field.solid,field.faces[0],field.faces[1],field.faces[2]]:
		var hash:=HashingContext.new();hash.start(HashingContext.HASH_SHA256);hash.update(bytes);hashes.append(hash.finish().hex_encode())
	return hashes
func _pixels(image:Image)->Dictionary:
	var bright:int=0;var dark:int=0;var sum:float=0;var count:int=0
	for y:int in range(0,image.get_height(),2):
		for x:int in range(0,image.get_width(),2):
			var c:Color=image.get_pixel(x,y);var l:float=c.r*.2126+c.g*.7152+c.b*.0722
			if l>.98:bright+=1
			if l<.025:dark+=1
			sum+=l;count+=1
	return {"near_white_fraction":float(bright)/count,"near_black_fraction":float(dark)/count,"mean_luminance":sum/count}
func _run()->void:
	DirAccess.make_dir_recursive_absolute(output);var viewer:=Viewer.new();root.add_child(viewer)
	while viewer.features.is_empty() or viewer._gi_preparing:await process_frame
	root.add_child(InputGuard.new());viewer.ui.hide();viewer._navigation.enabled=false;await _settle(viewer)
	if viewer._flow:viewer._flow_pause.button_pressed=true
	var field_id:int=viewer._flow.get_instance_id() if viewer._flow else 0
	var before:Dictionary=viewer._flow.summary() if viewer._flow else {};var hashes:Array=_arrays(viewer._flow.field) if viewer._flow else []
	var geometry:Dictionary=viewer._inspect(viewer.imported);var codes:Dictionary=viewer.cable_colors.duplicate(true);var materials:Array=viewer.cable_materials.duplicate(true)
	var checks:Dictionary={"actual_renderer":DisplayServer.get_name()!="headless"};var records:Array=[];var comparisons:Array=[]
	for quality:String in ["normal","high"]:
		var qi:int=1 if quality=="high" else 0;viewer._quality_options.select(qi);viewer._quality_options.item_selected.emit(qi);await _settle(viewer)
		for view:String in (["service-row"] if quick else ["service-row","gpu-aisle"]):
			var pose:Dictionary=viewer._initial_camera.duplicate(true);pose.merge(viewer.manifest.review.views[view],true);viewer._apply_camera(pose);await _settle(viewer)
			var camera:Dictionary=viewer._camera_record();var captures:int=viewer._reflections.captures_started
			var lights:Array=viewer._resolved_lights.duplicate(true);var gi:Dictionary=viewer._gi_record.duplicate(true);var images:Array=[]
			for variant:String in ["legacy","auto","aces","plus05","minus05","repeat"]:
				var index:int=2 if variant in ["legacy","aces"] else 0
				viewer._tone_options.select(index);viewer._tone_options.item_selected.emit(index)
				viewer._exposure_control.value=.5 if variant=="plus05" else -.5 if variant=="minus05" else 0
				if variant=="legacy":
					# Test-only prior display values on identical physical inputs; never presented as a selectable profile.
					viewer.environment.tonemap_white=1.0;viewer.environment.glow_intensity=.35;viewer.environment.glow_bloom=.02
				await _frames(32)
				var tag:String=quality+"-"+view+"-"+variant;var image:Image=root.get_texture().get_image();image.save_png(output.path_join(tag+".png"));images.append(image)
				checks[tag+"_geometry"]=viewer._inspect(viewer.imported)==geometry
				checks[tag+"_camera"]=viewer._camera_record()==camera
				checks[tag+"_lighting"]=viewer._resolved_lights==lights and viewer._gi_record==gi and viewer._reflections.captures_started==captures
				records.append({"tag":tag,"pixels":_pixels(image),"display":viewer._display_record.duplicate(true),"legacy_test_override":variant=="legacy","white":viewer.environment.tonemap_white,"glow":viewer.environment.glow_intensity})
				print(JSON.stringify(records.back()))
			var change:Dictionary=images[0].compute_image_metrics(images[1],true);var repeat:Dictionary=images[1].compute_image_metrics(images[5],true)
			comparisons.append({"quality":quality,"view":view,"legacy_to_auto":change,"auto_repeat":repeat})
			checks[quality+"_"+view+"_ev_pixels"]=_pixels(images[3]).mean_luminance>_pixels(images[1]).mean_luminance+.01 and _pixels(images[4]).mean_luminance<_pixels(images[1]).mean_luminance-.01
	viewer._tone_options.select(1);viewer._tone_options.item_selected.emit(1)
	checks.explicit_agx_fallback=viewer._display_record.fallback==(RenderingServer.get_current_rendering_method()!="forward_plus")
	viewer._tone_options.select(2);viewer._tone_options.item_selected.emit(2);viewer._exposure_control.value=.75
	viewer._quality_options.select(0);viewer._quality_options.item_selected.emit(0);await _settle(viewer)
	checks.display_survives_quality=viewer._tone_map=="aces" and viewer._exposure_ev==.75 and viewer.features.tone_mapper=="ACES" and absf(viewer.environment.tonemap_exposure-pow(2,.75))<.000001
	checks.palette_source_preserved=viewer.cable_colors==codes and viewer.cable_materials==materials
	checks.final_geometry=viewer._inspect(viewer.imported)==geometry
	var after:Dictionary={}
	if viewer._flow:
		after=viewer._flow.summary();checks.field_object=viewer._flow.get_instance_id()==field_id
		checks.field_arrays=_arrays(viewer._flow.field)==hashes
		checks.paused_field=after.paused and after.elapsed_seconds==before.elapsed_seconds and after.count==before.count and after.input_sha256==before.input_sha256 and after.field_sha256==before.field_sha256
		if after.has("diagnostic_readbacks"):checks.zero_readbacks=after.diagnostic_readbacks==0
	var passed:bool=checks.values().all(func(v:bool)->bool:return v)
	var report:Dictionary={"passed":passed,"checks":checks,"records":records,"comparisons":comparisons,"source_sha256":viewer.manifest.scene.sha256,"geometry":geometry,"field_before":before,"field_after":after,"field_array_hashes":hashes,"renderer":RenderingServer.get_current_rendering_method(),"adapter":RenderingServer.get_video_adapter_name()}
	var file:=FileAccess.open(output.path_join("display-controls.json"),FileAccess.WRITE);file.store_string(JSON.stringify(report,"\t"));file.close();print(JSON.stringify({"passed":passed,"checks":checks,"output":output}))
	viewer.free();await _frames(4);quit(0 if passed else 1)
