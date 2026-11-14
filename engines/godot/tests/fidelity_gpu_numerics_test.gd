extends SceneTree
const Field = preload("res://scripts/fidelity_field.gd")
const Kernel = preload("res://scripts/fidelity_gpu_kernel.gd")
var spec_path: String = ""
var output: String = ""

func _initialize() -> void:
	for arg: String in OS.get_cmdline_user_args():
		if arg.begins_with("--spec="): spec_path = arg.trim_prefix("--spec=")
		elif arg.begins_with("--output="): output = arg.trim_prefix("--output=")
	call_deferred("_run")

func _run() -> void:
	await process_frame
	var spec: Dictionary = JSON.parse_string(FileAccess.get_file_as_string(spec_path))
	var reports: Array = []; var passed: bool = DisplayServer.get_name() != "headless" and RenderingServer.get_current_rendering_method() == "forward_plus"
	for item: Dictionary in spec.cases:
		print("GPU numerical case: "+str(item.name))
		var field := Field.new(); var loaded: Dictionary = field.load_packet(FileAccess.get_file_as_bytes(item.path),item.sha256,item.sceneSha256)
		if not loaded.ok: passed = false; break
		var kernel := Kernel.new()
		var initialized: Array = []; var snapshots: Array = []
		kernel.initialized.connect(func(value: Dictionary): initialized.append(value),CONNECT_DEFERRED)
		kernel.snapshot_ready.connect(func(value: Dictionary): snapshots.append(value),CONNECT_DEFERRED)
		var configuration: Dictionary = Kernel.configuration(field,PackedInt32Array([0]))
		RenderingServer.call_on_render_thread(func(): kernel.initialize(configuration))
		while initialized.is_empty(): await process_frame
		if not initialized[0].ok:
			push_error(str(initialized[0])); passed = false
			RenderingServer.call_on_render_thread(func(): kernel.dispose()); break
		var records := PackedByteArray(); records.resize(item.queries.size()*48)
		for i: int in item.queries.size():
			var query: Dictionary = item.queries[i]
			for axis: int in 3: records.encode_float(i*48+axis*4,float(query.start[axis]))
			records.encode_float(i*48+28,float(query.seconds))
		RenderingServer.call_on_render_thread(func(): kernel.run_queries(records,item.queries.size()))
		while snapshots.is_empty(): await process_frame
		var state: Dictionary = snapshots.pop_front()
		var ok: bool = state.ok and state.records.size() == records.size()
		var difference: float = 0.0; var sample_difference: float = 0.0
		var statuses: Array[String] = ["stationary","moved","blocked","invalid","budget"]
		if ok:
			var bytes: PackedByteArray = state.records
			for i: int in item.queries.size():
				var query: Dictionary = item.queries[i]
				var actual := Vector3(bytes.decode_float(i*48),bytes.decode_float(i*48+4),bytes.decode_float(i*48+8))
				var expected := Vector3(query.expected[0],query.expected[1],query.expected[2])
				difference = maxf(difference,actual.distance_to(expected))
				var status: int = bytes.decode_u32(i*48+32)
				ok = ok and actual.is_finite() and status < statuses.size() and statuses[status] == query.status and actual.distance_to(expected) <= .0002
				if query.has("sample"):
					var sample := Vector3(bytes.decode_float(i*48+16),bytes.decode_float(i*48+20),bytes.decode_float(i*48+24))
					var expected_sample := Vector3(query.sample[0],query.sample[1],query.sample[2])
					sample_difference = maxf(sample_difference,sample.distance_to(expected_sample))
					ok = ok and sample.is_finite() and sample.distance_to(expected_sample) <= .0002
		RenderingServer.call_on_render_thread(func(): kernel.snapshot(item.queries.size(),true))
		while snapshots.is_empty(): await process_frame
		var uploaded: Dictionary = snapshots.pop_front()
		ok = ok and uploaded.input_hashes == item.arrays
		reports.append({"name":item.name,"passed":ok,"queries":item.queries.size(),"max_position_difference_m":difference,"max_sample_difference_mps":sample_difference,"gpu_input_hashes":uploaded.input_hashes,"shader_sha256":state.shader_sha256})
		passed = passed and ok
		RenderingServer.call_on_render_thread(func(): kernel.dispose())
		await process_frame
	var report := {"passed":passed,"gpu_compute":true,"rendered":false,"adapter":RenderingServer.get_video_adapter_name(),"renderer":RenderingServer.get_current_rendering_method(),"cases":reports}
	var file := FileAccess.open(output,FileAccess.WRITE); file.store_string(JSON.stringify(report,"\t")); file.close()
	print(JSON.stringify(report))
	for i: int in 3: await process_frame
	quit(0 if passed else 1)
