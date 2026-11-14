extends SceneTree
const Viewer = preload("res://scripts/fidelity_viewer.gd")
var output: String = ""

# The controls below are driven explicitly. Keep unrelated desktop input out of
# this deterministic pose check; native input/physics has its own runtime suite.
class InputGuard extends Node:
	func _input(_event: InputEvent) -> void:
		get_viewport().set_input_as_handled()

func _initialize() -> void:
	for arg: String in OS.get_cmdline_user_args():
		if arg.begins_with("--output="): output = arg.trim_prefix("--output=")
	call_deferred("_run")

func _run() -> void:
	DirAccess.make_dir_recursive_absolute(output)
	var viewer := Viewer.new(); root.add_child(viewer)
	while viewer.features.is_empty() or viewer._gi_preparing: await process_frame
	root.add_child(InputGuard.new())
	for _i: int in 4: await physics_frame
	var geometry: Dictionary = viewer._inspect(viewer.imported)
	var checks: Dictionary = {"actual_renderer":DisplayServer.get_name() != "headless"}
	var records: Array = []
	var names: Array = viewer.manifest.review.views.keys()
	for name_: String in ["project","gpu-aisle","service-row","rack-front","rack-rear"]:
		if not names.has(name_): checks[name_] = false; continue
		viewer._walk_button.button_pressed = true
		await physics_frame
		var entered: bool = viewer._navigation.walking
		var index: int = names.find(name_)
		viewer._view_options.select(index); viewer._view_options.item_selected.emit(index)
		for _i: int in 12: await RenderingServer.frame_post_draw
		var pose: Dictionary = viewer.manifest.review.camera.duplicate(true); pose.merge(viewer.manifest.review.views[name_],true)
		var expected: Vector3 = Vector3(pose.position[0],pose.position[1],pose.position[2])
		var direction: Vector3 = (Vector3(pose.target[0],pose.target[1],pose.target[2])-expected).normalized()
		var camera: Dictionary = viewer._camera_record()
		checks[name_] = entered and not viewer._navigation.walking and not viewer._walk_button.button_pressed and viewer.camera.position.distance_to(expected) < .0001 and (-viewer.camera.global_basis.z).distance_to(direction) < .0001 and absf(viewer.camera.fov-float(pose.verticalFovDeg)) < .0001 and viewer._inspect(viewer.imported) == geometry
		checks[name_+"_free"] = viewer._navigation._free_spawn(Vector3(expected.x,0,expected.z))
		viewer.ui.hide()
		for _i: int in 3: await RenderingServer.frame_post_draw
		var image: Image = root.get_texture().get_image()
		image.save_png(output.path_join(name_+".png")); viewer.ui.show()
		records.append({"name":name_,"camera":camera,"expected":pose,"walking":viewer._navigation.walking,"held_keys":viewer._navigation._keys.keys(),"drag":viewer._navigation._drag})
	var passed: bool = checks.values().all(func(value: bool): return value)
	var report := {"passed":passed,"checks":checks,"views":records,"geometry":geometry,"source_sha256":viewer.manifest.scene.sha256,"adapter":RenderingServer.get_video_adapter_name(),"renderer":RenderingServer.get_current_rendering_method()}
	var file := FileAccess.open(output.path_join("viewpoints.json"),FileAccess.WRITE); file.store_string(JSON.stringify(report,"\t")); file.close()
	print(JSON.stringify(report)); viewer.free()
	for _i: int in 4: await process_frame
	quit(0 if passed else 1)
