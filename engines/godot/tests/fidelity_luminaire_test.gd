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
	DirAccess.make_dir_recursive_absolute(output);var viewer:=Viewer.new();root.add_child(viewer)
	while viewer.features.is_empty() or viewer._gi_preparing:await process_frame
	root.add_child(InputGuard.new());viewer.ui.hide();viewer._navigation.enabled=false
	var light:Dictionary={}
	for spec:Dictionary in viewer._light_specs:
		if spec.has("containmentId"):light=spec;break
	assert(not light.is_empty())
	var source:=Vector3(light.position[0],light.position[1],light.position[2]);var right:Vector3=Vector3.DOWN.cross(Vector3(light.up[0],light.up[1],light.up[2]))
	var target:Vector3=source+right*(float(light.widthM)/2.0-.025)+Vector3.UP*.0165
	var point:Vector3=target-right*.24+Vector3.DOWN*.42+Vector3(light.up[0],light.up[1],light.up[2])*.13
	viewer._apply_camera({"position":[point.x,point.y,point.z],"target":[target.x,target.y,target.z],"up":[0,1,0],"verticalFovDeg":55,"nearM":.02,"farM":150})
	viewer._lod_options.select(1);viewer._lod_options.item_selected.emit(1)
	var geometry:Dictionary=viewer._inspect(viewer.imported);var records:Array=[]
	for quality:String in ["normal","high"]:
		var index:int=1 if quality=="high" else 0;viewer._quality_options.select(index);viewer._quality_options.item_selected.emit(index)
		await _frames(1)
		while viewer._gi_preparing or viewer._reflections.busy():await process_frame
		await _frames(64);var image:Image=root.get_texture().get_image();image.save_png(output.path_join("fixture-"+quality+".png"))
		assert(viewer._inspect(viewer.imported)==geometry and viewer._mesh_lod_mode=="full")
		records.append({"quality":quality,"camera":viewer._camera_record(),"display":viewer._display_record.duplicate(true),"geometry":viewer._inspect(viewer.imported),"physical_source":light})
	var report:Dictionary={"passed":true,"source_sha256":viewer.manifest.scene.sha256,"records":records,"adapter":RenderingServer.get_video_adapter_name(),"renderer":RenderingServer.get_current_rendering_method()}
	var file:=FileAccess.open(output.path_join("fixtures.json"),FileAccess.WRITE);file.store_string(JSON.stringify(report,"\t"));file.close();print(JSON.stringify({"passed":true,"output":output}))
	viewer.free();await _frames(4);quit()
