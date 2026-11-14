extends SceneTree
const Viewer = preload("res://scripts/fidelity_viewer.gd")
var checks: Array = []
var output: String = ""

func _initialize() -> void:
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--output="): output = arg.trim_prefix("--output=")
	call_deferred("_run")

func _check(value: bool, label: String) -> void:
	checks.append({"check": label, "passed": value})
	if not value: print("CHECK FAILED: "+label)

func _frames(count: int) -> void:
	for frame in range(count): await physics_frame
	await process_frame

func _key(code: int, pressed: bool) -> void:
	var event := InputEventKey.new(); event.keycode = code; event.physical_keycode = code; event.pressed = pressed
	if code >= KEY_A and code <= KEY_Z: event.unicode = code
	Input.parse_input_event(event); Input.flush_buffered_events()

func _button(code: int, pressed: bool, position_: Vector2 = Vector2(950, 530)) -> void:
	var event := InputEventMouseButton.new(); event.button_index = code; event.pressed = pressed; event.position = position_
	Input.parse_input_event(event); Input.flush_buffered_events()

func _motion(relative: Vector2) -> void:
	var event := InputEventMouseMotion.new(); event.relative = relative; event.position = Vector2(950, 530)
	event.screen_relative = relative
	Input.parse_input_event(event); Input.flush_buffered_events()

func _image(viewer: Node3D, name_: String) -> void:
	viewer.ui.hide()
	await RenderingServer.frame_post_draw
	await RenderingServer.frame_post_draw
	var image: Image = viewer.get_viewport().get_texture().get_image()
	_check(not image.is_empty() and image.save_png(output.path_join(name_)) == OK, "actual image: "+name_)
	viewer.ui.show()

func _run() -> void:
	DirAccess.make_dir_recursive_absolute(output)
	var viewer := Viewer.new(); root.add_child(viewer)
	while viewer._gi_preparing or viewer.features.is_empty(): await process_frame
	await _frames(3)
	var nav: Node3D = viewer._navigation
	var original: Transform3D = viewer.camera.global_transform
	var initial_meshes: int = int(viewer.statistics.mesh_instances)
	_check(DisplayServer.get_name() != "headless", "actual desktop backend")
	_check(nav.envelope_count == 9 and nav.reason.is_empty(), "six rack and three service envelopes imported")
	viewer._walk_button.button_pressed = true
	await _frames(1)
	_check(nav.walking and absf(viewer.camera.global_position.y-1.7) < .0001, "UI enters eye-level walk")
	var edit := LineEdit.new(); edit.position = Vector2(500, 20); edit.custom_minimum_size = Vector2(100,30); viewer.ui.add_child(edit); edit.grab_focus()
	var focused_position: Vector3 = viewer.camera.global_position
	_key(KEY_W, true); await _frames(10); _key(KEY_W, false)
	_check(viewer.camera.global_position.is_equal_approx(focused_position) and edit.text.to_lower() == "w", "typing in a focused UI control does not move the camera")
	edit.release_focus(); edit.queue_free(); await process_frame
	var start: Vector3 = viewer.camera.global_position
	_key(KEY_W, true); await _frames(60); _key(KEY_W, false)
	var moved: Vector3 = viewer.camera.global_position
	_check(moved.x-start.x > 1.2 and moved.x-start.x < 1.6 and absf(moved.y-1.7) < .0001, "W moves in metres per physics second at fixed eye height")
	_key(KEY_D, true); await _frames(120)
	var stopped: Vector3 = viewer.camera.global_position
	_check(stopped.z > .4 and stopped.z < .535 and nav.player.is_on_wall(), "capsule stops before rack front")
	_key(KEY_SHIFT, true); await _frames(30); _key(KEY_D, false); _key(KEY_SHIFT, false)
	_check(viewer.camera.global_position.z < .535, "faster movement cannot pass rack")
	_button(MOUSE_BUTTON_RIGHT, true); _motion(Vector2(-628, 30)); await _frames(1)
	_check(Input.mouse_mode == Input.MOUSE_MODE_CAPTURED and nav._pitch < 0, "RMB captures and changes look")
	_button(MOUSE_BUTTON_RIGHT, false, Vector2(20,20))
	_check(Input.mouse_mode == Input.MOUSE_MODE_VISIBLE, "RMB release restores cursor")
	await _image(viewer, "walk-rack.png")
	_key(KEY_ESCAPE, true); _key(KEY_ESCAPE, false); await _frames(1)
	_check(not nav.walking and not viewer._walk_button.button_pressed and Input.mouse_mode == Input.MOUSE_MODE_VISIBLE, "Esc exits walk and updates UI")
	var pose: Dictionary = viewer._initial_camera.duplicate(true)
	pose.position = [4.0, 1.7, 0]; pose.target = [4.4, 1.7, 0]
	viewer._apply_camera(pose); viewer._walk_button.button_pressed = true
	_key(KEY_W, true); await _frames(60)
	_check(viewer.camera.global_position.x > 4.1 and viewer.camera.global_position.x < 4.181, "capsule stops at room wall")
	_key(KEY_A, true); await _frames(20); _key(KEY_A, false); _key(KEY_W, false)
	_check(viewer.camera.global_position.z < -.2 and viewer.camera.global_position.x < 4.181, "diagonal movement slides along wall")
	viewer._apply_camera(viewer._initial_camera); viewer._walk_button.button_pressed = true
	_key(KEY_W, true); await _frames(3)
	viewer.get_window().focus_exited.emit(); var before: Vector3 = viewer.camera.global_position
	await _frames(10)
	_check(viewer.camera.global_position.is_equal_approx(before) and nav._keys.is_empty(), "focus-loss signal clears held movement")
	# Start from an inspection camera inside a rack: choose a collision-free nearby spawn.
	viewer._apply_camera({"position": [0, 1.7, 1.35], "target": [1, 1.7, 1.35], "verticalFovDeg": 46})
	viewer._walk_button.button_pressed = true
	_check(nav.walking and nav._free_spawn(nav.player.global_position) and nav.player.global_position.distance_to(Vector3(0,0,1.35)) > .2, "walk mode relocates an occupied inspection spawn")
	viewer._apply_camera(viewer._initial_camera)
	var radius: float = viewer.camera.global_position.distance_to(nav.target)
	var old: Vector3 = viewer.camera.global_position
	_button(MOUSE_BUTTON_LEFT, true); _motion(Vector2(30, 10)); _button(MOUSE_BUTTON_LEFT, false)
	_check(not viewer.camera.global_position.is_equal_approx(old) and absf(viewer.camera.global_position.distance_to(nav.target)-radius)<.0001, "inspection orbit preserves target radius")
	old = nav.target; var offset: Vector3 = viewer.camera.global_position-nav.target
	_button(MOUSE_BUTTON_RIGHT, true); _motion(Vector2(20, 10)); _button(MOUSE_BUTTON_RIGHT, false)
	_check(not nav.target.is_equal_approx(old) and (viewer.camera.global_position-nav.target).is_equal_approx(offset), "inspection pan preserves view direction")
	_button(MOUSE_BUTTON_WHEEL_UP, true)
	_check(viewer.camera.global_position.distance_to(nav.target) < radius, "wheel changes inspection distance")
	var reset: Button
	for candidate: Node in viewer.ui.find_children("*", "Button", true, false):
		if candidate.text == "Restore exported camera": reset = candidate
	reset.pressed.emit(); await _frames(1)
	_check(viewer.camera.global_transform.is_equal_approx(original) and not nav.walking, "restore button returns exact exported camera")
	_check(int(viewer._inspect(viewer.imported).mesh_instances) == initial_meshes, "navigation preserves render geometry")
	var scroll: ScrollContainer = viewer.ui.find_children("*", "ScrollContainer", true, false)[0]
	old = viewer.camera.global_position
	_button(MOUSE_BUTTON_WHEEL_DOWN, true, Vector2(80,500)); await process_frame
	_check(scroll.scroll_vertical > 0 and viewer.camera.global_position.is_equal_approx(old), "panel scroll reaches clipped controls without zooming scene")
	await _image(viewer, "restored-aisle.png")
	await RenderingServer.frame_post_draw
	var ui_image: Image = viewer.get_viewport().get_texture().get_image(); ui_image.save_png(output.path_join("controls.png")); ui_image = null
	var passed: bool = checks.all(func(entry: Dictionary) -> bool: return entry.passed)
	var report := {"test": "native-navigation-input-physics-and-restoration", "passed": passed, "checks": checks, "source_sha256": viewer.manifest.scene.sha256, "adapter": RenderingServer.get_video_adapter_name(), "renderer": RenderingServer.get_current_rendering_method(), "envelopes": nav.envelope_count, "eye_height_m": 1.7, "rack_stop": [stopped.x, stopped.y, stopped.z]}
	var file := FileAccess.open(output.path_join("navigation.json"), FileAccess.WRITE); file.store_string(JSON.stringify(report,"\t")); file.close()
	print(JSON.stringify(report))
	viewer.queue_free(); await process_frame; quit(0 if passed else 1)
