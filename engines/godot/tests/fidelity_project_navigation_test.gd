extends SceneTree
const Viewer = preload("res://scripts/fidelity_viewer.gd")
var output: String = ""
var expected: int = 0
var checks: Array = []

func _initialize() -> void:
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--output="): output = arg.trim_prefix("--output=")
		if arg.begins_with("--expected-envelopes="): expected = arg.trim_prefix("--expected-envelopes=").to_int()
	call_deferred("_run")

func _check(value: bool, label: String) -> void:
	checks.append({"check": label, "passed": value})
	if not value: print("CHECK FAILED: "+label)

func _frames(count: int) -> void:
	for frame in range(count): await physics_frame
	await process_frame

func _key(code: int, pressed: bool) -> void:
	var event := InputEventKey.new(); event.keycode = code; event.physical_keycode = code; event.pressed = pressed
	Input.parse_input_event(event); Input.flush_buffered_events()

func _image(viewer: Node3D, name_: String) -> void:
	viewer.ui.hide(); await RenderingServer.frame_post_draw; await RenderingServer.frame_post_draw
	var image: Image = viewer.get_viewport().get_texture().get_image()
	_check(not image.is_empty() and image.save_png(output.path_join(name_)) == OK, "actual image: "+name_)
	viewer.ui.show()

func _run() -> void:
	DirAccess.make_dir_recursive_absolute(output)
	var viewer := Viewer.new(); root.add_child(viewer)
	while viewer._gi_preparing or viewer.features.is_empty(): await process_frame
	await _frames(3)
	var nav: Node3D = viewer._navigation; var original: Transform3D = viewer.camera.global_transform
	_check(DisplayServer.get_name() != "headless" and viewer.manifest.review.representation == "project-hall", "actual project desktop scene")
	_check(expected > 0 and nav.envelope_count == expected and nav.reason.is_empty(), "all exported picking envelopes imported")
	var bounds: Dictionary = viewer.manifest.review.project.bounds
	_check(nav.room.position.is_equal_approx(Vector3(0,0,-float(bounds.depth))) and nav.room.size.is_equal_approx(Vector3(bounds.width,bounds.height,bounds.depth)), "room bounds retain project metres and axes")
	viewer._walk_button.button_pressed = true; await _frames(1)
	_check(nav.walking and absf(viewer.camera.global_position.y-1.7)<.0001 and nav._free_spawn(nav.player.global_position), "overhead project camera enters a free eye-level spawn")
	var mouse := InputEventMouseButton.new(); mouse.position = Vector2(950,530); mouse.button_index = MOUSE_BUTTON_RIGHT; mouse.pressed = true; Input.parse_input_event(mouse); Input.flush_buffered_events()
	var motion := InputEventMouseMotion.new(); motion.position = mouse.position; motion.relative.y = nav._pitch/.0025; motion.screen_relative = motion.relative; Input.parse_input_event(motion); Input.flush_buffered_events()
	mouse = InputEventMouseButton.new(); mouse.position = Vector2(950,530); mouse.button_index = MOUSE_BUTTON_RIGHT; mouse.pressed = false; Input.parse_input_event(mouse); Input.flush_buffered_events()
	_check(absf(nav._pitch)<.001 and Input.mouse_mode == Input.MOUSE_MODE_VISIBLE,"RMB levels the project walk view and releases cursor")
	var start: Vector3 = viewer.camera.global_position
	_key(KEY_W,true); _key(KEY_SHIFT,true); await _frames(120); _key(KEY_W,false); _key(KEY_SHIFT,false)
	_check(nav._free_spawn(nav.player.global_position) and absf(viewer.camera.global_position.y-1.7)<.0001 and nav.room.has_point(nav.player.global_position+Vector3.UP), "moving capsule stays outside equipment and inside hall")
	await _image(viewer,"walk-project.png")
	_key(KEY_ESCAPE,true); _key(KEY_ESCAPE,false); await _frames(1)
	_check(not nav.walking and Input.mouse_mode == Input.MOUSE_MODE_VISIBLE, "Esc returns to inspection")
	var reset: Button
	for candidate: Node in viewer.ui.find_children("*","Button",true,false):
		if candidate.text == "Restore exported camera": reset = candidate
	reset.pressed.emit(); await _frames(1)
	_check(viewer.camera.global_transform.is_equal_approx(original), "project camera restores exactly")
	_check(int(viewer._inspect(viewer.imported).mesh_instances) == int(viewer.statistics.mesh_instances), "physics proxies do not alter imported render instances")
	await _image(viewer,"restored-project.png")
	var passed: bool = checks.all(func(entry: Dictionary) -> bool: return entry.passed)
	var report := {"test":"native-project-navigation", "passed":passed,"checks":checks,"source_sha256":viewer.manifest.scene.sha256,"project":viewer.manifest.review.project,"adapter":RenderingServer.get_video_adapter_name(),"renderer":RenderingServer.get_current_rendering_method(),"envelopes":nav.envelope_count,"eye_height_m":1.7,"start":[start.x,start.y,start.z]}
	var file := FileAccess.open(output.path_join("navigation.json"),FileAccess.WRITE); file.store_string(JSON.stringify(report,"\t")); file.close(); print(JSON.stringify(report))
	viewer.queue_free(); await process_frame; quit(0 if passed else 1)
