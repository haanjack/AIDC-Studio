extends SceneTree
const Batching = preload("res://scripts/fidelity_batching.gd")

func _initialize() -> void:
	call_deferred("_run")

func _run() -> void:
	var scene := Node3D.new(); root.add_child(scene)
	scene.position = Vector3(1, 0, 1); scene.rotation.y = 0.3
	var parent := Node3D.new(); parent.rotation.y = 0.6; parent.scale = Vector3(1.1, 0.9, 0.85); scene.add_child(parent)
	var mesh := BoxMesh.new(); mesh.material = StandardMaterial3D.new()
	var expected: Dictionary = {}
	for i in range(9):
		var node := MeshInstance3D.new(); node.mesh = mesh; parent.add_child(node)
		node.position = Vector3(float(i % 3) * 0.2, float(i / 3) * 0.1, 0)
		node.rotation.y = i * 0.1; node.set_meta("equipmentId", "rack-%s" % i)
		expected["rack-%s" % i] = node.global_transform
	var transparent := MeshInstance3D.new(); transparent.mesh = BoxMesh.new(); parent.add_child(transparent)
	var glass := StandardMaterial3D.new(); glass.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	transparent.material_override = glass
	var result: Dictionary = Batching.apply(scene)
	var actual: Dictionary = {}
	for batch: Node in scene.find_children("*", "MultiMeshInstance3D", true, false):
		var multi := batch as MultiMeshInstance3D
		var sources: Array = multi.get_meta("aidcInstances")
		for i in range(multi.multimesh.instance_count):
			actual[sources[i].equipmentId] = multi.global_transform * multi.multimesh.get_instance_transform(i)
	var passed: bool = actual.size() == expected.size() and int(result.batches) > 0 and is_instance_valid(transparent) and transparent.get_parent() == parent
	for key: String in expected:
		passed = passed and actual.has(key) and (expected[key] as Transform3D).is_equal_approx(actual.get(key, Transform3D.IDENTITY))
	print(JSON.stringify({"test": "native-batching-world-transforms-and-identity", "passed": passed, "instances": actual.size(), "batching": result, "expected_first": str(expected.get("rack-0")), "actual_first": str(actual.get("rack-0")), "expected_last": str(expected.get("rack-8")), "actual_last": str(actual.get("rack-8")), "transparent_preserved": is_instance_valid(transparent) and transparent.get_parent() == parent}))
	scene.free()
	quit(0 if passed else 1)
