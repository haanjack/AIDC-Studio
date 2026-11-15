extends SceneTree
## Close inspection of an unchanged handoff. Poses are supplied separately so
## the original scene/camera recipe and any solved-field binding stay intact.
const Viewer = preload("res://scripts/fidelity_viewer.gd")
var output: String = ""
var poses_path: String = ""

class InputGuard extends Node:
	func _input(_event: InputEvent) -> void:
		get_viewport().set_input_as_handled()

func _initialize() -> void:
	for arg: String in OS.get_cmdline_user_args():
		if arg.begins_with("--output="): output = arg.trim_prefix("--output=")
		elif arg.begins_with("--poses="): poses_path = arg.trim_prefix("--poses=")
	call_deferred("_run")

func _run() -> void:
	var recipe: Variant = JSON.parse_string(FileAccess.get_file_as_string(poses_path))
	if not recipe is Dictionary or not recipe.get("shots") is Array or recipe.shots.is_empty():
		push_error("Missing cable inspection poses"); quit(1); return
	DirAccess.make_dir_recursive_absolute(output)
	var viewer := Viewer.new(); root.add_child(viewer)
	while viewer.features.is_empty() or viewer._gi_preparing: await process_frame
	root.add_child(InputGuard.new()); viewer._navigation.enabled = false; viewer.ui.hide()
	var geometry: Dictionary = viewer._inspect(viewer.imported)
	var original_recipe: Dictionary = viewer.manifest.review.duplicate(true)
	var checks: Dictionary = {"actual_renderer": DisplayServer.get_name() != "headless", "source": viewer.manifest.scene.sha256 == recipe.sourceSha256}
	var records: Array = []
	for shot: Dictionary in recipe.shots:
		var name_: String = shot.name
		if not name_.is_valid_filename() or "." in name_ or name_.is_empty():
			push_error("Invalid inspection filename"); viewer.free(); quit(1); return
		viewer._apply_camera(shot)
		# This is an inspection image, not a frame-time measurement. Allow local
		# reflection selection and temporal lighting to settle at each position.
		for _i: int in 60: await RenderingServer.frame_post_draw
		var image: Image = root.get_texture().get_image()
		var saved: bool = not image.is_empty() and image.save_png(output.path_join(name_+".png")) == OK
		var low: float = 1.0; var high: float = 0.0; var total: float = 0.0
		for y: int in 36:
			for x: int in 64:
				var pixel: Color = image.get_pixel(int(x*image.get_width()/64),int(y*image.get_height()/36))
				var value: float = pixel.r*.2126+pixel.g*.7152+pixel.b*.0722
				low = minf(low,value); high = maxf(high,value); total += value
		var pose: Dictionary = viewer._camera_record()
		var expected: Vector3 = Vector3(shot.position[0],shot.position[1],shot.position[2])
		var direction: Vector3 = (Vector3(shot.target[0],shot.target[1],shot.target[2])-expected).normalized()
		checks[name_] = saved and total/(64*36) > .005 and high-low > .02 and viewer.camera.position.distance_to(expected) < .0001 and (-viewer.camera.global_basis.z).distance_to(direction) < .0001 and viewer._inspect(viewer.imported) == geometry and viewer.manifest.review == original_recipe
		records.append({"name":name_,"camera":pose,"expected":shot,"width":image.get_width(),"height":image.get_height(),"image_luminance":{"min":low,"max":high,"mean":total/(64*36)}})
	var passed: bool = checks.values().all(func(value: bool): return value)
	var report := {"passed":passed,"checks":checks,"shots":records,"geometry":geometry,"source_sha256":viewer.manifest.scene.sha256,"adapter":RenderingServer.get_video_adapter_name(),"api":RenderingServer.get_video_adapter_api_version(),"renderer":RenderingServer.get_current_rendering_method(),"features":viewer.features,"scope":"Inspection pixels and unchanged source/geometry; no manufacturer bend certification or FPS acceptance."}
	var file := FileAccess.open(output.path_join("cable-inspection.json"),FileAccess.WRITE); file.store_string(JSON.stringify(report,"\t")); file.close()
	print(JSON.stringify({"passed":passed,"checks":checks,"output":output})); viewer.free()
	for _i: int in 4: await process_frame
	quit(0 if passed else 1)
