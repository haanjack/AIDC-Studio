extends SceneTree
## Actual close hardware frames for an external 8/2/8 comparison; no performance assertions.
const Viewer=preload("res://scripts/fidelity_viewer.gd")
var output:String=""
var cell:float=2.0
class InputGuard extends Node:
	func _input(_event:InputEvent)->void:get_viewport().set_input_as_handled()
func _initialize()->void:
	for arg:String in OS.get_cmdline_user_args():
		if arg.begins_with("--output="):output=arg.trim_prefix("--output=")
		if arg.begins_with("--batch-cell-m="):cell=arg.trim_prefix("--batch-cell-m=").to_float()
	call_deferred("_run")
func _frames(n:int)->void:
	for i:int in n:await RenderingServer.frame_post_draw
func _run()->void:
	DirAccess.make_dir_recursive_absolute(output);var viewer:=Viewer.new();viewer._batch_cell_m=cell;root.add_child(viewer)
	while viewer.features.is_empty() or viewer._gi_preparing:await process_frame
	root.add_child(InputGuard.new());viewer.ui.hide();viewer._navigation.enabled=false
	var geometry:Dictionary=viewer._inspect(viewer.imported);var source:String=viewer.manifest.scene.sha256;var records:Array=[]
	var checks:Dictionary={"actual_renderer":DisplayServer.get_name()!="headless","requested_cell":viewer.statistics.batching.spatial_cell_m==cell}
	for quality:int in [0,1]:
		viewer._quality_options.select(quality);viewer._quality_options.item_selected.emit(quality)
		while viewer._gi_preparing:await process_frame
		for view:String in ["rack-front","rack-rear"]:
			var pose:Dictionary=viewer._initial_camera.duplicate(true);pose.merge(viewer.manifest.review.views[view],true);viewer._apply_camera(pose)
			viewer._reflections._elapsed=.35;await _frames(1)
			while viewer._reflections.busy():await _frames(1)
			await _frames(128)
			var tag:String=("high" if quality==1 else "normal")+"-"+view;var image:Image=root.get_texture().get_image();image.save_png(output.path_join(tag+".png"))
			records.append({"id":tag,"image":tag+".png","camera":viewer._camera_record(),"features":viewer.features.duplicate(true)})
			checks[tag+"_geometry"]=viewer._inspect(viewer.imported)==geometry
	var passed:bool=checks.values().all(func(v:bool)->bool:return v)
	var report:Dictionary={"passed":passed,"checks":checks,"source_sha256":source,"records":records,"geometry":geometry,"batching":viewer.statistics.batching,"renderer":RenderingServer.get_current_rendering_method(),"adapter":RenderingServer.get_video_adapter_name()}
	var file:=FileAccess.open(output.path_join("batching-views.json"),FileAccess.WRITE);file.store_string(JSON.stringify(report,"\t"));file.close();print(JSON.stringify({"passed":passed,"output":output}));viewer.free();await _frames(4);quit(0 if passed else 1)
