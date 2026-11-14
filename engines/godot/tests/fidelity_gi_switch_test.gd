extends SceneTree
const Viewer = preload("res://scripts/fidelity_viewer.gd")

func _initialize() -> void:
	call_deferred("_run")

func _settled(viewer: Node3D) -> void:
	while viewer._gi_preparing or viewer.features.is_empty(): await process_frame
	await process_frame

func _run() -> void:
	var viewer := Viewer.new(); root.add_child(viewer)
	await _settled(viewer)
	var passed: bool = viewer.features.gi_effective == "ambient"
	passed = passed and int(viewer.features.area_lights) == 0
	var advanced: bool = RenderingServer.get_current_rendering_method() == "forward_plus"
	passed = passed and viewer._gi_options.disabled == not advanced
	viewer._quality_options.select(1); viewer._quality_options.item_selected.emit(1)
	await _settled(viewer)
	passed = passed and viewer.features.gi_effective == ("sdfgi" if advanced else "ambient")
	var high_area_count: int = int(viewer.features.area_lights)
	if advanced and ClassDB.class_exists("AreaLight3D"):
		passed = passed and high_area_count == viewer._light_specs.filter(func(light: Dictionary) -> bool: return light.has("widthM") and light.has("depthM")).size()
	var key: String = ""
	var memory: Array[float] = []
	if advanced:
		viewer._gi_options.select(3); viewer._gi_options.item_selected.emit(3)
		await _settled(viewer)
		key = viewer._gi_record.key
		passed = passed and viewer._voxel.visible and not viewer.environment.sdfgi_enabled and viewer._gi_record.state == "hit"
		var voxel_id: int = viewer._voxel.get_instance_id()
		var view_controls: OptionButton = viewer._view_options
		viewer._scale_options.select(0); viewer._scale_options.item_selected.emit(0)
		await process_frame
		passed = passed and viewer._render_scale == .5 and viewer._voxel.get_instance_id() == voxel_id and viewer._gi_record.key == key
		viewer._scale_options.select(2); viewer._scale_options.item_selected.emit(2)
		await process_frame
		var previous: Vector3 = viewer.camera.position
		if view_controls.item_count > 1:
			view_controls.select(1); view_controls.item_selected.emit(1)
		else:
			# Project handoffs have one exported view. Exercise the real orbit input instead.
			var point: Vector2 = viewer.get_viewport().get_visible_rect().size*.8
			var button := InputEventMouseButton.new(); button.position = point; button.button_index = MOUSE_BUTTON_LEFT; button.pressed = true
			Input.parse_input_event(button); Input.flush_buffered_events()
			var motion := InputEventMouseMotion.new(); motion.position = point; motion.relative = Vector2(30,10); motion.screen_relative = motion.relative
			Input.parse_input_event(motion); Input.flush_buffered_events()
			button = InputEventMouseButton.new(); button.position = point; button.button_index = MOUSE_BUTTON_LEFT; button.pressed = false
			Input.parse_input_event(button); Input.flush_buffered_events()
		await process_frame
		passed = passed and not viewer.camera.position.is_equal_approx(previous) and viewer._voxel.get_instance_id() == voxel_id and viewer._gi_record.key == key
		viewer._gi_options.select(1); viewer._gi_options.item_selected.emit(1)
		await _settled(viewer)
		passed = passed and not viewer._voxel.visible and not viewer.environment.sdfgi_enabled
		viewer._gi_options.select(0); viewer._gi_options.item_selected.emit(0)
		await _settled(viewer)
		passed = passed and viewer.environment.sdfgi_enabled and not viewer._voxel.visible
		# Measure the same settled SDFGI phase after repeated GI switches, rather than
		# confusing different methods' resident buffers with a growing allocation.
		for cycle in range(6):
			viewer._gi_options.select(3); viewer._gi_options.item_selected.emit(3)
			await _settled(viewer)
			passed = passed and viewer._gi_record.key == key and viewer._gi_record.state == "hit"
			viewer._gi_options.select(0); viewer._gi_options.item_selected.emit(0)
			await _settled(viewer)
			for frame in range(16): await process_frame
			memory.append(Performance.get_monitor(Performance.RENDER_TEXTURE_MEM_USED))
		passed = passed and memory.back() - memory[1] <= 2 * 1024 * 1024
		# Explicit VoxelGI survives a graphics-profile change with the correct light model
		# and a distinct cache key; returning to high reuses its verified area-light cache.
		viewer._gi_options.select(3); viewer._gi_options.item_selected.emit(3)
		await _settled(viewer)
		viewer._quality_options.select(0); viewer._quality_options.item_selected.emit(0)
		await _settled(viewer)
		passed = passed and viewer._gi_record.key != key and viewer._voxel.visible and int(viewer.features.area_lights) == 0
		viewer._quality_options.select(1); viewer._quality_options.item_selected.emit(1)
		await _settled(viewer)
		passed = passed and viewer._gi_record.key == key and viewer._gi_record.state == "hit" and int(viewer.features.area_lights) == high_area_count
	else:
		passed = passed and viewer.features.fallback and viewer._voxel == null and viewer._gi_options.disabled
	print(JSON.stringify({"test": "native-GI-controls-mutual-exclusion-and-camera-cache", "passed": passed, "renderer": RenderingServer.get_current_rendering_method(), "cache_key": key, "high_area_lights": high_area_count, "texture_memory_samples": memory}))
	viewer.queue_free(); await process_frame; quit(0 if passed else 1)
