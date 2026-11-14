extends SceneTree
const Viewer = preload("res://scripts/fidelity_viewer.gd")
const Flow = preload("res://scripts/fidelity_flow.gd")
const GPUFlow = preload("res://scripts/fidelity_gpu_flow.gd")
var output: String = ""

func _initialize() -> void:
	for arg: String in OS.get_cmdline_user_args():
		if arg.begins_with("--output="): output = arg.trim_prefix("--output=")
	call_deferred("_run")

func _run() -> void:
	var viewer := Viewer.new(); root.add_child(viewer)
	while viewer._gi_preparing or viewer.features.is_empty(): await process_frame
	if not viewer._flow or viewer._flow is GPUFlow or DisplayServer.get_name() == "headless":
		push_error("Actual native renderer, solved field and --flow-backend=cpu (or Compatibility fallback) are required"); quit(2); return
	var flow: Node3D = viewer._flow
	var geometry: Dictionary = viewer._inspect(viewer.imported)
	var sha: String = flow.field.sha256
	var checks: Dictionary = {}
	for i: int in 20: await process_frame
	checks.moving = flow.moved_steps > 0 and flow.elapsed > 0
	viewer._flow_pause.button_pressed = true
	var time0: float = flow.elapsed; var original: PackedVector3Array = flow.positions.duplicate()
	for i: int in 3: await process_frame
	flow.step(.2)
	checks.paused = flow.paused and flow.elapsed == time0 and flow.positions == original
	viewer._flow_speed.select(3); viewer._flow_speed.item_selected.emit(3)
	checks.speed_control = flow.speed == 2.0
	viewer._flow_pause.button_pressed = false
	flow.step(.01*flow.speed)
	checks.speed_time = absf(flow.elapsed-time0-.02) < 1e-6
	viewer._flow_pause.button_pressed = true
	var densities: Array = []
	for count_: int in [1000,4000,10000,20000]:
		viewer._flow_density.select([1000,4000,10000,20000].find(count_)); viewer._flow_density.item_selected.emit([1000,4000,10000,20000].find(count_))
		var before: PackedVector3Array = flow.positions.duplicate()
		flow.paused = false; flow.step(.01); flow.paused = true
		var ok: bool = flow.count == count_ and flow._heads.multimesh.instance_count == count_ and flow._tails.multimesh.instance_count == count_
		for i: int in [0,1,count_-1]:
			ok = ok and flow.field.fluid_cell(flow.positions[i]) >= 0
			ok = ok and flow._heads.multimesh.get_instance_transform(i).origin.distance_to(Flow.world(flow.positions[i])) < .0001
			var tail: Transform3D = flow._tails.multimesh.get_instance_transform(i)
			if absf(tail.basis.determinant()) > 1e-12:
				ok = ok and flow.field.fluid_segment(before[i],flow.positions[i])
				var first: Vector3 = tail*Vector3(0,0,.5); var last: Vector3 = tail*Vector3(0,0,-.5)
				ok = ok and ((first.distance_to(Flow.world(before[i])) < .0001 and last.distance_to(Flow.world(flow.positions[i])) < .0001) or (last.distance_to(Flow.world(before[i])) < .0001 and first.distance_to(Flow.world(flow.positions[i])) < .0001))
		densities.append({"count":count_,"passed":ok,"update_cpu_ms":flow.update_ms})
		checks["density_%d" % count_] = ok
	flow.set_density(4000); flow.paused = false
	for i: int in 12: await process_frame
	flow.paused = true; viewer.ui.hide()
	# Same frozen camera/geometry/particles; only visibility differs between these images.
	for i: int in 4: await RenderingServer.frame_post_draw
	var with_flow: Image = root.get_texture().get_image()
	flow.hide()
	for i: int in 4: await RenderingServer.frame_post_draw
	var without_flow: Image = root.get_texture().get_image()
	var pixels: int = 0
	for y: int in with_flow.get_height():
		for x: int in with_flow.get_width():
			var a: Color = with_flow.get_pixel(x,y); var b: Color = without_flow.get_pixel(x,y)
			if maxf(absf(a.r-b.r),maxf(absf(a.g-b.g),absf(a.b-b.b))) > .04: pixels += 1
	checks.visible_pixels = pixels > 15
	checks.geometry_preserved = viewer._inspect(viewer.imported) == geometry
	checks.field_preserved = flow.field.sha256 == sha
	flow.show(); viewer.ui.show()
	viewer._bridge_session = "flow-test"; viewer._bridge_control_path = output+".control.json"
	var control := FileAccess.open(viewer._bridge_control_path,FileAccess.WRITE)
	control.store_string(JSON.stringify({"schema":"aidc.native-control/1","sessionId":"flow-test","sequence":1,"kind":"stale"})); control.close()
	viewer._bridge_poll(.3)
	checks.stale_hidden = flow.paused and not flow.visible and viewer._bridge_stale
	var passed: bool = true
	for value: bool in checks.values(): passed = passed and value
	var report := {"passed":passed,"rendered":true,"adapter":RenderingServer.get_video_adapter_name(),"renderer":RenderingServer.get_current_rendering_method(),"source_sha256":viewer.manifest.scene.sha256,"field":flow.summary(),"checks":checks,"densities":densities,"changed_pixels":pixels,"geometry":geometry}
	with_flow.save_png(output+".with.png"); without_flow.save_png(output+".without.png")
	var file := FileAccess.open(output,FileAccess.WRITE); file.store_string(JSON.stringify(report,"\t")); file.close()
	print(JSON.stringify(report)); viewer.free()
	for i: int in 3: await process_frame
	quit(0 if passed else 1)
