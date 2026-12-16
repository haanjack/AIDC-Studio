extends SceneTree
const Inspection = preload("res://scripts/fidelity_rack_inspection.gd")

func _initialize() -> void:
	call_deferred("_run")

func _run() -> void:
	var view := Inspection.new()
	root.add_child(view)
	var scene := Node3D.new()
	root.add_child(scene)
	var rack := Node3D.new()
	scene.add_child(rack)
	rack.position = Vector3(2, .1, -3)
	rack.rotation.y = PI / 2
	rack.set_meta("extras", {
		"aidcCollision":{"center":[0,1,0],"size":[.6,2,1.2]},
		"aidcRackInspection":{"rackName":"SU01","slots":[{"title":"GPU","location":"U5","center":[0,1,0],"size":[.5,.2,.95]}]},
		"aidcPorts":[
			{"text":"P1 · 800 Gb/s","face":"front","center":[.1,1,-.45],"size":[.025,.015,.004]},
			{"text":"rear","face":"rear","center":[.1,1,.45],"size":[.025,.015,.004]},
			{"text":"TCS · 120 L/min","face":"top","center":[0,2.08,0],"size":[.10,.035,.10]},
			{"text":13,"face":"top"},
		]
	})
	view.configure(scene)
	var xf := rack.global_transform
	var front := xf * Vector3(.1,1,-1)
	var rear := xf * Vector3(.1,1,1)
	var passed := view.caption_between(front,rear) == "P1 · 800 Gb/s"
	passed = passed and view.caption_between(rear,front) == "rear"
	passed = passed and view.caption_between(xf*Vector3(0,2.5,0),xf*Vector3(0,1.5,0)) == "TCS · 120 L/min"
	passed = passed and view.caption_between(xf*Vector3(0,1,-1),xf*Vector3(0,1,1)) == "GPU\nSU01\nU5"
	passed = passed and view.caption_between(xf*Vector3(0,1,-1),xf*Vector3(0,1,1),true).is_empty()
	print(JSON.stringify({"test":"native-port-inspection","passed":passed}))
	scene.free()
	view.free()
	quit(0 if passed else 1)
