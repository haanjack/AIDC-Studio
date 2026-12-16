extends SceneTree

const Finish := preload("res://scripts/fidelity_equipment_finish.gd")

func _initialize() -> void:
	_run.call_deferred()

func _run() -> void:
	var rack := Node3D.new()
	root.add_child(rack)
	rack.rotation.y = PI / 2
	var marker := MeshInstance3D.new()
	var box := BoxMesh.new()
	box.size = Vector3(0.003, 2.0, 0.012)
	var material := StandardMaterial3D.new()
	material.emission_enabled = true
	box.material = material
	marker.mesh = box
	rack.add_child(marker)
	var finish := Finish.new()
	finish.bind([{"name": "aidc-rack-interior-light-left"}], [material])
	finish.configure_interior_lights(rack)
	var lights := rack.find_children("*", "Light3D", true, false)
	assert(finish.has_interior_lights() and lights.size() > 0)
	assert(not lights[0].visible)
	finish.set_interior_lights(true, Vector3.ZERO)
	assert(not material.emission_enabled)
	for light: Light3D in lights:
		assert(light.visible and rack.to_local(light.global_position).z < -0.1)
		var aim := rack.global_basis.inverse() * -light.global_basis.z
		assert(aim.x > 0.0 and aim.z > 0.0)
	finish.update_interior_lights(1.0, Vector3(20.0, 0.0, 0.0))
	assert(not lights[0].visible)
	finish.set_interior_lights(false, Vector3.ZERO)
	finish.update_interior_lights(1.0, Vector3.ZERO)
	assert(not lights[0].visible and not material.emission_enabled)
	print("Rack lights stay invisible and follow the rotated rack")
	quit()
