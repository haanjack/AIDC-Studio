extends SceneTree
const Viewer = preload("res://scripts/fidelity_viewer.gd")
const GPUFlow = preload("res://scripts/fidelity_gpu_flow.gd")
const Flow = preload("res://scripts/fidelity_flow.gd")
const Field = preload("res://scripts/fidelity_field.gd")
var output: String = ""
var spec_path: String = ""

func _initialize() -> void:
	for arg: String in OS.get_cmdline_user_args():
		if arg.begins_with("--output="): output = arg.trim_prefix("--output=")
		elif arg.begins_with("--spec="): spec_path = arg.trim_prefix("--spec=")
	call_deferred("_run")

func _frames(amount: int = 4) -> void:
	for _i: int in amount: await RenderingServer.frame_post_draw

func _position(bytes: PackedByteArray, i: int, stride: int = 48) -> Vector3:
	return Vector3(bytes.decode_float(i*stride),bytes.decode_float(i*stride+4),bytes.decode_float(i*stride+8))

func _region_delta(a: Image, b: Image, screen: Vector2, radius_: int = 3) -> float:
	var largest: float = 0
	for y: int in range(maxi(0,int(screen.y)-radius_),mini(a.get_height(),int(screen.y)+radius_+1)):
		for x: int in range(maxi(0,int(screen.x)-radius_),mini(a.get_width(),int(screen.x)+radius_+1)):
			var delta: Color = a.get_pixel(x,y)-b.get_pixel(x,y)
			largest = maxf(largest,maxf(absf(delta.r),maxf(absf(delta.g),absf(delta.b))))
	return largest

func _run() -> void:
	var viewer := Viewer.new(); root.add_child(viewer)
	while viewer.features.is_empty() or viewer._gi_preparing: await process_frame
	if not viewer._flow is GPUFlow or not viewer._flow.gpu_ready:
		push_error("This test requires the actual GPU backend"); quit(2); return
	var flow: GPUFlow = viewer._flow
	var spec: Dictionary = JSON.parse_string(FileAccess.get_file_as_string(spec_path))
	var expected: Dictionary = spec.cases[0]
	var checks: Dictionary = {}
	var geometry: Dictionary = viewer._inspect(viewer.imported)
	await _frames(20)
	checks.resident_playback = flow.summary().diagnostic_readbacks == 0 and flow.summary().gpu_dispatch_submissions > 5
	viewer._flow_pause.button_pressed = true
	await _frames()
	var state0: Dictionary = await flow.diagnostic(true,true)
	checks.lossless_gpu_inputs = state0.ok and state0.input_hashes == expected.arrays
	var time0: float = flow.elapsed
	await _frames()
	flow.step(.1)
	var state1: Dictionary = await flow.diagnostic()
	checks.paused = flow.paused and flow.elapsed == time0 and state0.records == state1.records
	viewer._flow_speed.select(3); viewer._flow_speed.item_selected.emit(3)
	viewer._flow_pause.button_pressed = false
	flow.step(.01*flow.speed)
	checks.speed = flow.speed == 2.0 and absf(flow.elapsed-time0-.02) < 1e-6
	await _frames(8)
	viewer._flow_pause.button_pressed = true
	var moving: Dictionary = await flow.diagnostic()
	checks.moving = moving.records != state1.records
	var densities: Array = []
	for count_: int in [1000,4000,10000,20000]:
		var index: int = [1000,4000,10000,20000].find(count_)
		viewer._flow_density.select(index); viewer._flow_density.item_selected.emit(index)
		flow.paused = false; flow.step(.01); flow.paused = true
		var snapshot: Dictionary = await flow.diagnostic(false,true)
		var ok: bool = snapshot.ok and flow.count == count_ and flow._heads.multimesh.visible_instance_count == count_
		var positions: PackedByteArray = snapshot.records
		var current: PackedByteArray = snapshot.images[0]; var previous: PackedByteArray = snapshot.images[1]
		for i: int in count_:
			var point: Vector3 = _position(positions,i)
			var cell: int = flow.field.fluid_cell(point)
			ok = ok and cell >= 0 and point.distance_to(_position(current,i,16)) < .0001
			if cell >= 0: ok = ok and current.decode_float(i*16+12) == flow.field.temperature[cell]
			if previous.decode_float(i*16+12) > 0: ok = ok and flow.field.fluid_segment(_position(previous,i,16),point)
		checks["density_%d" % count_] = ok
		densities.append({"count":count_,"passed":ok})
	var frozen: Dictionary = await flow.diagnostic()
	var texture: RID = flow._head_texture.texture_rd_rid
	var profile: String = viewer.profile
	await viewer._set_profile("high" if profile == "normal" else "normal")
	var after_quality: Dictionary = await flow.diagnostic()
	checks.quality_preserves_field = frozen.records == after_quality.records and texture == flow._head_texture.texture_rd_rid
	await viewer._set_profile(profile)
	# Four controlled fluid points test the draw shader's actual projection/axes independently.
	var points := PackedVector3Array(); points.resize(4)
	var distances: Array[float] = [INF,INF,INF,INF]
	var viewport: Vector2 = root.get_visible_rect().size
	var targets: Array[Vector2] = [viewport*Vector2(.25,.25),viewport*Vector2(.75,.25),viewport*Vector2(.25,.75),viewport*Vector2(.75,.75)]
	for cell: int in flow.seeds:
		var point: Vector3 = flow.field.origin+Vector3(cell%flow.field.dims.x+.5,int(cell/flow.field.dims.x)%flow.field.dims.y+.5,int(cell/(flow.field.dims.x*flow.field.dims.y))+.5)*flow.field.cs
		var world: Vector3 = Flow.world(point)
		if viewer.camera.is_position_behind(world): continue
		var screen: Vector2 = viewer.camera.unproject_position(world)
		if screen.x < 8 or screen.x > viewport.x-8 or screen.y < 8 or screen.y > viewport.y-8: continue
		for i: int in 4:
			var distance: float = screen.distance_squared_to(targets[i])
			if distance < distances[i]: distances[i] = distance; points[i] = point
	checks.probe_points = distances.all(func(value: float): return is_finite(value))
	viewer.imported.hide(); viewer.ui.hide()
	var probe: Dictionary = await flow.render_probe(points)
	checks.probe_upload = probe.ok
	await _frames(12)
	var probe_with: Image = root.get_texture().get_image(); flow.hide(); await _frames(12)
	var probe_without: Image = root.get_texture().get_image()
	var probe_deltas: Array = []
	for i: int in 4:
		var delta: float = _region_delta(probe_with,probe_without,viewer.camera.unproject_position(Flow.world(points[i])))
		probe_deltas.append(delta); checks["projection_%d" % i] = delta > .04
	var cube := MeshInstance3D.new(); var box := BoxMesh.new(); box.size = Vector3(.2,.2,.2); cube.mesh = box
	var material := StandardMaterial3D.new(); material.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED; material.albedo_color = Color("#223344"); cube.material_override = material
	root.add_child(cube)
	var first_world: Vector3 = Flow.world(points[0]); cube.position = first_world-(first_world-viewer.camera.global_position).normalized()*.4
	flow.show(); await _frames(16)
	var occluded_with: Image = root.get_texture().get_image(); flow.hide(); await _frames(16)
	var occluded_without: Image = root.get_texture().get_image()
	var occlusion_delta: float = _region_delta(occluded_with,occluded_without,viewer.camera.unproject_position(first_world))
	checks.opaque_depth = occlusion_delta < .025
	cube.free(); viewer.imported.show(); flow.show(); flow.set_density(4000)
	viewer._flow_pause.button_pressed = false
	await _frames(12)
	viewer._flow_pause.button_pressed = true
	await _frames()
	var with_flow: Image = root.get_texture().get_image(); flow.hide(); await _frames()
	var without_flow: Image = root.get_texture().get_image()
	var changed: int = 0
	for y: int in with_flow.get_height():
		for x: int in with_flow.get_width():
			if _region_delta(with_flow,without_flow,Vector2(x,y),0) > .04: changed += 1
	checks.visible_pixels = changed > 15
	checks.geometry_preserved = geometry == viewer._inspect(viewer.imported)
	flow.show(); viewer.ui.show()
	viewer._bridge_session = "gpu-flow-test"; viewer._bridge_control_path = output+".control.json"
	var command := FileAccess.open(viewer._bridge_control_path,FileAccess.WRITE)
	command.store_string(JSON.stringify({"schema":"aidc.native-control/1","sessionId":"gpu-flow-test","sequence":1,"kind":"stale"})); command.close()
	viewer._bridge_poll(.3)
	await _frames()
	var stale0: Dictionary = await flow.diagnostic(); await _frames(); var stale1: Dictionary = await flow.diagnostic()
	checks.stale_hidden = flow.paused and not flow.visible and stale0.records == stale1.records
	var summary: Dictionary = flow.summary()
	var source_field: RefCounted = flow.field
	var cleanup: Array = []; var retained: RefCounted = flow._kernel
	retained.released.connect(func(value: Dictionary): cleanup.append(value),CONNECT_DEFERRED)
	viewer.free()
	while cleanup.is_empty(): await process_frame
	checks.cleanup = cleanup[0].buffers == 8 and cleanup[0].images == 2 and cleanup[0].disposed
	# Release a node while render-thread initialization is pending. Queued cleanup retains only
	# the kernel, so neither deferred initialization nor device resources outlive their owner.
	var pending := GPUFlow.new(); root.add_child(pending)
	pending.configure(source_field,4000)
	var pending_kernel: RefCounted = pending._kernel
	var pending_cleanup: Array = []
	pending_kernel.released.connect(func(value: Dictionary): pending_cleanup.append(value),CONNECT_DEFERRED)
	pending.free()
	while pending_cleanup.is_empty(): await process_frame
	checks.cleanup_during_initialization = pending_cleanup[0].buffers == 8 and pending_cleanup[0].images == 2
	var stationary_spec: Dictionary = spec.cases.filter(func(item: Dictionary): return item.name == "stationary")[0]
	var stationary_field := Field.new()
	var stationary_loaded: Dictionary = stationary_field.load_packet(FileAccess.get_file_as_bytes(stationary_spec.path),stationary_spec.sha256,stationary_spec.sceneSha256)
	var stationary := GPUFlow.new(); root.add_child(stationary)
	stationary.configure(stationary_field,4000)
	while not stationary.gpu_ready and stationary.gpu_error.is_empty(): await process_frame
	stationary.paused = true
	var stationary_snapshot: Dictionary = await stationary.diagnostic()
	checks.stationary_empty = stationary_loaded.ok and stationary_snapshot.ok and stationary_snapshot.records.is_empty() and stationary.count == 0 and stationary._heads.multimesh.visible_instance_count == 0
	var stationary_kernel: RefCounted = stationary._kernel; var stationary_cleanup: Array = []
	stationary_kernel.released.connect(func(value: Dictionary): stationary_cleanup.append(value),CONNECT_DEFERRED)
	stationary.free()
	while stationary_cleanup.is_empty(): await process_frame
	var passed: bool = true
	for value: bool in checks.values(): passed = passed and value
	var report := {"passed":passed,"rendered":true,"gpu_compute":true,"adapter":RenderingServer.get_video_adapter_name(),"checks":checks,"densities":densities,"probe_deltas":probe_deltas,"occlusion_delta":occlusion_delta,"changed_pixels":changed,"field":summary,"cleanup":cleanup,"geometry":geometry}
	with_flow.save_png(output+".with.png"); without_flow.save_png(output+".without.png"); probe_with.save_png(output+".projection.png")
	var file := FileAccess.open(output,FileAccess.WRITE); file.store_string(JSON.stringify(report,"\t")); file.close()
	print(JSON.stringify(report))
	for i: int in 4: await process_frame
	quit(0 if passed else 1)
