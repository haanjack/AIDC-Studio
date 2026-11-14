extends Node3D
## Level-floor walkthrough. Declared equipment envelopes are collision proxies, not CFD solids.
signal mode_changed(walking: bool)
const EYE_HEIGHT := 1.7
const BODY_HEIGHT := 1.8
const RADIUS := 0.22

var camera: Camera3D
var walking: bool = false
var enabled: bool = true
var reason: String = ""
var envelope_count: int = 0
var room: AABB
var target := Vector3.ZERO
var player: CharacterBody3D
var capsule: CapsuleShape3D
var _keys := {}
var _drag: int = 0
var _yaw: float = 0.0
var _pitch: float = 0.0

func configure(review_camera: Camera3D, imported: Node3D, manifest: Dictionary) -> void:
	camera = review_camera
	get_window().focus_exited.connect(release_controls)
	target = Vector3(manifest.review.camera.target[0], manifest.review.camera.target[1], manifest.review.camera.target[2])
	var bounds: Dictionary = manifest.get("room", {})
	if bounds.is_empty() and manifest.review.get("representation") == "project-hall":
		var hall: Dictionary = manifest.review.project.bounds
		bounds = {"min": [0, 0, -float(hall.depth)], "max": [float(hall.width), float(hall.height), 0]}
	if bounds.is_empty():
		reason = "Walkthrough needs declared room and equipment envelopes."
		return
	room = AABB(Vector3(bounds.min[0], bounds.min[1], bounds.min[2]), Vector3(bounds.max[0]-bounds.min[0], bounds.max[1]-bounds.min[1], bounds.max[2]-bounds.min[2]))
	if room.size.y < BODY_HEIGHT + .02:
		reason = "Room has insufficient walking clearance."
		return
	# Flatten transformed local boxes to conservative world AABBs. Rotated/skewed envelopes
	# may block extra space but cannot open a path through the declared equipment volume.
	for node: Node in [imported] + imported.find_children("*", "Node3D", true, false):
		var spec: Variant = node.get_meta("extras", {}).get("aidcCollision")
		if not spec is Dictionary or not node is Node3D: continue
		var size_ := Vector3(spec.size[0], spec.size[1], spec.size[2])
		var center := Vector3(spec.center[0], spec.center[1], spec.center[2])
		var box: AABB = (node as Node3D).global_transform * AABB(center-size_/2.0, size_)
		_box(box.get_center(), box.size); envelope_count += 1
	if envelope_count == 0:
		reason = "This scene has no declared equipment collision envelopes."
		return
	for axis in [0, 2]:
		for side in [-1, 1]:
			var center: Vector3 = room.get_center(); var size_: Vector3 = room.size
			center[axis] = room.position[axis]-.1 if side < 0 else room.end[axis]+.1
			size_[axis] = .2; _box(center, size_)
	player = CharacterBody3D.new(); player.name = "WalkCapsule"; add_child(player)
	player.motion_mode = CharacterBody3D.MOTION_MODE_FLOATING
	player.collision_layer = 0; player.collision_mask = 2; player.safe_margin = .002
	capsule = CapsuleShape3D.new(); capsule.radius = RADIUS; capsule.height = BODY_HEIGHT
	var shape := CollisionShape3D.new(); shape.shape = capsule; shape.position.y = BODY_HEIGHT/2.0; player.add_child(shape)

func _box(center: Vector3, size_: Vector3) -> void:
	var body := StaticBody3D.new(); body.collision_layer = 2; body.collision_mask = 0; add_child(body)
	body.global_position = center
	var shape := CollisionShape3D.new(); var box := BoxShape3D.new(); box.size = size_; shape.shape = box; body.add_child(shape)

func adopt_pose(pose: Dictionary) -> void:
	set_walk(false)
	target = Vector3(pose.target[0], pose.target[1], pose.target[2])

func _free_spawn(point: Vector3) -> bool:
	if point.x < room.position.x+RADIUS or point.x > room.end.x-RADIUS or point.z < room.position.z+RADIUS or point.z > room.end.z-RADIUS: return false
	var query := PhysicsShapeQueryParameters3D.new(); query.shape = capsule; query.collision_mask = 2
	query.transform.origin = Vector3(point.x, room.position.y+BODY_HEIGHT/2.0, point.z)
	return get_world_3d().direct_space_state.intersect_shape(query, 1).is_empty()

func set_walk(value: bool) -> bool:
	release_controls()
	if value:
		if not enabled or not reason.is_empty() or not player: return false
		var origin := Vector3(clampf(camera.global_position.x, room.position.x+RADIUS+.01, room.end.x-RADIUS-.01), room.position.y, clampf(camera.global_position.z, room.position.z+RADIUS+.01, room.end.z-RADIUS-.01))
		var spawn: Vector3 = origin; var found: bool = _free_spawn(spawn)
		# Bounded search prevents starting inside an equipment envelope after an inspection view.
		for ring in range(1, 41):
			if found: break
			for spoke in range(16):
				var angle: float = TAU * spoke/16.0
				var candidate: Vector3 = origin + Vector3(cos(angle), 0, sin(angle))*ring*.25
				if _free_spawn(candidate): spawn = candidate; found = true; break
		if not found: return false
		player.global_position = spawn
		var forward: Vector3 = -camera.global_basis.z
		_yaw = atan2(-forward.x, -forward.z); _pitch = asin(clampf(forward.y, -.996, .996))
		walking = true; _walk_camera()
	else:
		if walking: target = camera.global_position-camera.global_basis.z*2.0
		walking = false
	mode_changed.emit(walking)
	return true

func release_controls() -> void:
	_keys.clear(); _drag = 0
	if player: player.velocity = Vector3.ZERO
	if Input.mouse_mode == Input.MOUSE_MODE_CAPTURED: Input.mouse_mode = Input.MOUSE_MODE_VISIBLE

func _exit_tree() -> void:
	release_controls()

func _input(event: InputEvent) -> void:
	# Always consume releases, including releases over UI controls, to avoid stuck motion.
	if event is InputEventKey and not event.pressed: _keys.erase(event.physical_keycode if event.physical_keycode else event.keycode)
	if event is InputEventMouseButton and not event.pressed and event.button_index == _drag:
		_drag = 0
		if Input.mouse_mode == Input.MOUSE_MODE_CAPTURED: Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
	if event is InputEventKey and event.pressed and event.keycode == KEY_ESCAPE:
		if walking: set_walk(false)
		else: release_controls()

func _unhandled_input(event: InputEvent) -> void:
	if not enabled or not camera: return
	if walking and event is InputEventKey:
		var key: int = event.physical_keycode if event.physical_keycode else event.keycode
		if key in [KEY_W, KEY_A, KEY_S, KEY_D, KEY_SHIFT] and event.pressed:
			_keys[key] = true; get_viewport().set_input_as_handled()
	elif event is InputEventMouseButton and event.pressed:
		if event.button_index in [MOUSE_BUTTON_LEFT, MOUSE_BUTTON_RIGHT, MOUSE_BUTTON_MIDDLE]:
			if walking and event.button_index != MOUSE_BUTTON_RIGHT: return
			_drag = event.button_index
			if walking: Input.mouse_mode = Input.MOUSE_MODE_CAPTURED
			var focus: Control = get_viewport().gui_get_focus_owner()
			if focus: focus.release_focus()
			get_viewport().set_input_as_handled()
		elif not walking and event.button_index in [MOUSE_BUTTON_WHEEL_UP, MOUSE_BUTTON_WHEEL_DOWN]:
			var offset: Vector3 = camera.global_position-target
			var distance: float = clampf(offset.length() * (.9 if event.button_index == MOUSE_BUTTON_WHEEL_UP else 1.1), .08, 2000.0)
			camera.global_position = target+offset.normalized()*distance; get_viewport().set_input_as_handled()
	elif event is InputEventMouseMotion and _drag:
		# Export pixel size and desktop window scale must not change look sensitivity.
		var relative: Vector2 = event.screen_relative if event.screen_relative != Vector2.ZERO else event.relative
		if walking:
			_yaw -= relative.x*.0025; _pitch = clampf(_pitch-relative.y*.0025, deg_to_rad(-85), deg_to_rad(85)); _walk_camera()
		elif _drag == MOUSE_BUTTON_LEFT:
			var offset: Vector3 = camera.global_position-target
			var yaw: float = atan2(offset.x, offset.z)-relative.x*.005
			var pitch: float = clampf(asin(offset.normalized().y)+relative.y*.005, deg_to_rad(-85), deg_to_rad(85))
			camera.global_position = target+Vector3(sin(yaw)*cos(pitch), sin(pitch), cos(yaw)*cos(pitch))*offset.length()
			camera.look_at(target, Vector3.UP)
		else:
			var shift: Vector3 = (-camera.global_basis.x*relative.x+camera.global_basis.y*relative.y)*camera.global_position.distance_to(target)*.0015
			camera.global_position += shift; target += shift
		get_viewport().set_input_as_handled()

func _physics_process(_delta: float) -> void:
	if not enabled or not walking or not player: return
	var direction := Vector3(float(_keys.has(KEY_D))-float(_keys.has(KEY_A)), 0, float(_keys.has(KEY_S))-float(_keys.has(KEY_W)))
	player.velocity = Basis(Vector3.UP, _yaw)*direction.normalized()*(2.8 if _keys.has(KEY_SHIFT) else 1.4)
	player.move_and_slide(); _walk_camera()

func _walk_camera() -> void:
	camera.global_position = player.global_position+Vector3(0, EYE_HEIGHT, 0)
	camera.global_rotation = Vector3(_pitch, _yaw, 0)
