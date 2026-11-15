extends SceneTree
const GI = preload("res://scripts/fidelity_gi.gd")

func _initialize() -> void:
	call_deferred("_run")

func _run() -> void:
	var engine := {"version": "test", "hash": "one"}
	var lights := [{"position": [0, 3, 0], "direction": [0, -1, 0], "energy": 1.0}]
	var box := AABB(Vector3(-3, -0.2, -3), Vector3(6, 4, 6))
	var original: Dictionary = GI.descriptor("source-a", lights, box, 128, engine)
	var key: String = GI.cache_key(original)
	var serialized: String = JSON.stringify(original)
	var round_trip: Dictionary = JSON.parse_string(JSON.stringify({"input_json": serialized}))
	var passed: bool = key == GI.cache_key(GI.descriptor("source-a", lights, box, 128, engine))
	passed = passed and round_trip.input_json == serialized
	passed = passed and key != GI.cache_key(GI.descriptor("source-b", lights, box, 128, engine))
	passed = passed and key != GI.cache_key(GI.descriptor("source-a", [{"position": [0, 3, 0], "direction": [0, -1, 0], "energy": 2.0}], box, 128, engine))
	passed = passed and key != GI.cache_key(GI.descriptor("source-a", [{"position": [0, 3, 0], "direction": [0, -0.8, 0.6], "energy": 1.0}], box, 128, engine))
	passed = passed and key != GI.cache_key(GI.descriptor("source-a", lights, box.grow(0.1), 128, engine))
	passed = passed and key != GI.cache_key(GI.descriptor("source-a", lights, box, 256, engine))
	passed = passed and key != GI.cache_key(GI.descriptor("source-a", lights, box, 128, {"version": "test", "hash": "two"}))
	var oriented := [{"position": [0,3,0],"direction": [0,-1,0],"right": [1,0,0],"up": [0,0,-1],"energy": 1.0}]
	var rolled: Array = oriented.duplicate(true); rolled[0].right = [0,0,-1]; rolled[0].up = [-1,0,0]
	passed = passed and GI.cache_key(GI.descriptor("source-a", oriented, box, 128, engine)) != GI.cache_key(GI.descriptor("source-a", rolled, box, 128, engine))
	var textured:Dictionary=original.duplicate(true);textured.asset_texture_signature="pyramid-a"
	var revised:Dictionary=textured.duplicate(true);revised.asset_texture_signature="pyramid-b"
	passed=passed and key!=GI.cache_key(textured) and GI.cache_key(textured)!=GI.cache_key(revised)
	var cache_passed:bool=passed
	var parent := Node3D.new(); root.add_child(parent); parent.position = Vector3(4, 1, 2); parent.rotation.y = 0.4
	var scene := Node3D.new(); parent.add_child(scene); scene.rotation.y = 0.3; scene.scale = Vector3(1.2, 0.8, 1.1)
	var mesh := BoxMesh.new(); var red := StandardMaterial3D.new(); red.albedo_color = Color.RED; mesh.material = red
	var green := StandardMaterial3D.new(); green.albedo_color = Color.GREEN
	var single := MeshInstance3D.new(); scene.add_child(single); single.mesh = mesh; single.position.x = 2.0; single.material_override = green
	single.gi_mode = GeometryInstance3D.GI_MODE_STATIC
	var repeated := MultiMeshInstance3D.new(); scene.add_child(repeated)
	var multi := MultiMesh.new(); multi.transform_format = MultiMesh.TRANSFORM_3D; multi.mesh = mesh; multi.instance_count = 3; repeated.multimesh = multi
	repeated.material_override = green; repeated.gi_mode = GeometryInstance3D.GI_MODE_STATIC
	var transforms: Array[Transform3D] = [single.global_transform]
	for i in range(3):
		var transform := Transform3D(Basis(Vector3.UP, 0.1 * i), Vector3(i * 0.5, i * 0.2, 0))
		multi.set_instance_transform(i, transform); transforms.append(repeated.global_transform * transform)
	var hidden := MeshInstance3D.new(); scene.add_child(hidden); hidden.mesh = mesh; hidden.hide()
	var source: Dictionary = GI.bake_source(scene, parent)
	passed = passed and int(source.instances) == 4
	for i in range(4):
		var instance := source.root.get_child(i) as MeshInstance3D
		passed = passed and instance.global_transform.is_equal_approx(transforms[i]) and instance.layers == 0 and instance.is_visible_in_tree()
		passed = passed and instance.get_active_material(0) == green
	passed = passed and single.material_override == green and repeated.material_override == green and mesh.material == red
	print(JSON.stringify({"test": "GI-source-transforms-overrides-and-cache-invalidation", "passed": passed, "cache_invalidation":cache_passed,"renderer":RenderingServer.get_current_rendering_method(),"display":DisplayServer.get_name(),"instances": source.instances, "runtime_voxel_bake": ClassDB.class_has_method("VoxelGI", "bake"), "runtime_lightmap_bake": ClassDB.class_has_method("LightmapGI", "bake"), "runtime_area_lights": ClassDB.class_exists("AreaLight3D")}))
	parent.free(); quit(0 if passed else 1)
