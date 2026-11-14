extends SceneTree
const Field = preload("res://scripts/fidelity_field.gd")
const Flow = preload("res://scripts/fidelity_flow.gd")
var spec_path: String = ""

func _initialize() -> void:
	for arg: String in OS.get_cmdline_user_args():
		if arg.begins_with("--spec="): spec_path = arg.trim_prefix("--spec=")
	call_deferred("_run")

func _run() -> void:
	var spec: Dictionary = JSON.parse_string(FileAccess.get_file_as_string(spec_path))
	var reports: Array = []; var passed: bool = true
	for item: Dictionary in spec.cases:
		var bytes: PackedByteArray = FileAccess.get_file_as_bytes(item.path)
		var field := Field.new(); var loaded: Dictionary = field.load_packet(bytes,item.sha256,item.sceneSha256)
		var ok: bool = loaded.ok
		var difference: float = 0.0
		if ok:
			ok = field.digest(field.temperature.to_byte_array()) == item.arrays[0] and field.digest(field.velocity.to_byte_array()) == item.arrays[1] and field.digest(field.solid) == item.arrays[2]
			for i: int in 3: ok = ok and field.digest(field.faces[i]) == item.arrays[3+i]
			for query: Dictionary in item.queries:
				var start := Vector3(query.start[0],query.start[1],query.start[2])
				var actual: Vector3 = field.advect(start,float(query.seconds))
				var expected := Vector3(query.expected[0],query.expected[1],query.expected[2])
				difference = maxf(difference,actual.distance_to(expected))
				ok = ok and field.step_status == query.status and actual.distance_to(expected) <= .0002
				if query.has("sample"):
					var sample: Vector3 = field.sample_flow(start)
					ok = ok and sample.distance_to(Vector3(query.sample[0],query.sample[1],query.sample[2])) <= .0002
			var wrong := Field.new()
			if item.name == "stationary":
				var flow := Flow.new(); var configured: Dictionary = flow.configure(field)
				ok = ok and configured.ok and flow.count == 0 and flow.summary().stationary
				flow.free()
			ok = ok and not wrong.load_packet(bytes,"0".repeat(64),item.sceneSha256).ok
			ok = ok and not wrong.load_packet(bytes,item.sha256,"f".repeat(64)).ok
			var corrupted: PackedByteArray = bytes.duplicate(); corrupted[-1] = corrupted[-1]^1
			ok = ok and not wrong.load_packet(corrupted,item.sha256,item.sceneSha256).ok
		passed = passed and ok
		reports.append({"name":item.name,"passed":ok,"load":loaded,"queries":item.queries.size(),"max_position_difference_m":difference})
	var result := {"passed":passed,"rendered":false,"cases":reports}
	var file := FileAccess.open(spec.output,FileAccess.WRITE); file.store_string(JSON.stringify(result,"\t")); file.close()
	print(JSON.stringify(result)); quit(0 if passed else 1)
