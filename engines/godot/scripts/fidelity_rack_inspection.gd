extends PanelContainer

const Contract = preload("res://scripts/fidelity_contract.gd")
const REACH_M := 3.0
var _racks: Array[Dictionary] = []
var _heading := Label.new()
var _details := Label.new()
var _remaining := 0.0
var _pressed_at := Vector2.INF
var _click := false
var _pinned := ""
var _pinned_at := Vector2.ZERO

func configure(imported: Node3D) -> void:
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	var lines := VBoxContainer.new()
	lines.mouse_filter = Control.MOUSE_FILTER_IGNORE
	lines.add_theme_constant_override("separation", 4)
	add_child(lines)
	_heading.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_heading.add_theme_color_override("font_color", Color("#ffffff"))
	_heading.add_theme_font_size_override("font_size", 22)
	lines.add_child(_heading)
	_details.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_details.add_theme_color_override("font_color", Color("#d4e4f2"))
	_details.add_theme_font_size_override("font_size", 16)
	lines.add_child(_details)
	var background := StyleBoxFlat.new()
	background.bg_color = Color("#17212a")
	background.border_color = Color("#60798e")
	background.set_border_width_all(1)
	background.set_corner_radius_all(6)
	for side: int in [SIDE_LEFT, SIDE_TOP, SIDE_RIGHT, SIDE_BOTTOM]:
		background.set_content_margin(side, 12)
	add_theme_stylebox_override("panel", background)
	hide()
	for node: Node3D in imported.find_children("*", "Node3D", true, false):
		var extras: Dictionary = node.get_meta("extras", {})
		var envelope: Variant = extras.get("aidcCollision")
		if not envelope is Dictionary: continue
		var bounds := _bounds(envelope)
		if not bounds.has_volume(): continue
		var inspection: Variant = extras.get("aidcRackInspection", {})
		var rack := {"bounds":bounds,"inverse":node.global_transform.affine_inverse(),"tag":"","slots":[],"ports":[]}
		var ports: Variant = extras.get("aidcPorts")
		if ports is Array and ports.size() <= 4096:
			for port: Variant in ports:
				if not port is Dictionary or not port.get("text") is String: continue
				if port.get("face") not in ["front", "rear", "top"]: continue
				var socket := _bounds(port)
				if not socket.has_volume(): continue
				rack.ports.append({"bounds":socket,"face":port.face,"text":str(port.text).left(512)})
				# Top couplings can project above the cabinet. Navigation keeps its own envelope.
				rack.bounds = rack.bounds.merge(socket)
		if inspection is Dictionary and inspection.get("slots") is Array and inspection.slots.size() <= 256:
			var rack_name: Variant = inspection.get("rackName", "")
			if rack_name is String and not rack_name.is_empty():
				rack.tag = rack_name.left(70)
			elif inspection.get("tag") is String:
				rack.tag = "Rack " + str(inspection.tag).left(64)
			for slot: Variant in inspection.slots:
				if not slot is Dictionary: continue
				var title: Variant = slot.get("title")
				var location: Variant = slot.get("location")
				if not title is String or not location is String:
					if not slot.get("label") is String or not slot.get("unit") is String: continue
					title = "Device " + str(slot.label)
					location = "Mounting position " + str(slot.unit)
				var device_bounds := _bounds(slot)
				if device_bounds.has_volume():
					rack.slots.append({"bounds":device_bounds,"text":"%s\n%s\n%s" % [str(title).left(70),rack.tag,str(location).left(70)]})
		_racks.append(rack)

func _bounds(spec: Dictionary) -> AABB:
	if not Contract.finite_vector(spec.get("size")) or not Contract.finite_vector(spec.get("center")): return AABB()
	var extent := Contract.vector(spec.size)
	return AABB(Contract.vector(spec.center) - extent * 0.5, extent)

func caption_at(camera: Camera3D, point: Vector2, ports_only := false) -> String:
	var start := camera.project_ray_origin(point)
	var finish := start + camera.project_ray_normal(point) * REACH_M
	return caption_between(start, finish, ports_only)

func caption_between(start: Vector3, finish: Vector3, ports_only := false) -> String:
	var nearest: Dictionary = {}
	var nearest_depth := 1.0
	for rack: Dictionary in _racks:
		var t := _hit_fraction(rack.bounds, rack.inverse * start, rack.inverse * finish)
		if t < nearest_depth:
			nearest_depth = t
			nearest = rack
	if nearest.is_empty(): return ""
	var local_start: Vector3 = nearest.inverse * start
	var local_finish: Vector3 = nearest.inverse * finish
	var text := ""
	var device_depth := 1.0
	var ray := local_finish - local_start
	for port: Dictionary in nearest.ports:
		if port.face == "top" and ray.y >= 0: continue
		if port.face == "front" and ray.z <= 0: continue
		if port.face == "rear" and ray.z >= 0: continue
		var depth := _hit_fraction(port.bounds, local_start, local_finish)
		if depth < device_depth:
			device_depth = depth
			text = port.text
	if ports_only or not text.is_empty(): return text
	for slot: Dictionary in nearest.slots:
		var t := _hit_fraction(slot.bounds, local_start, local_finish)
		if t < device_depth:
			device_depth = t
			text = slot.text
	return text

func _hit_fraction(bounds: AABB, start: Vector3, finish: Vector3) -> float:
	if bounds.has_point(start): return 0.0
	var hit: Variant = bounds.intersects_segment(start, finish)
	if hit == null: return INF
	return start.distance_to(hit) / start.distance_to(finish)

# Observe clicks without consuming drag-to-orbit events from the navigation controller.
func _input(event: InputEvent) -> void:
	if event is InputEventKey and event.pressed and event.keycode == KEY_ESCAPE:
		_pinned = ""
	if event is InputEventMouseButton and event.button_index == MOUSE_BUTTON_LEFT:
		if event.pressed:
			_pressed_at = event.position
		else:
			_click = _pressed_at.distance_to(event.position) <= 4.0
			_pressed_at = Vector2.INF
			_remaining = 0.0

func update_hover(delta: float, camera: Camera3D, allowed: bool) -> void:
	if not allowed or _racks.is_empty():
		_pinned = ""
		_click = false
		hide()
		return
	_remaining -= delta
	if _remaining > 0.0: return
	_remaining = 0.10
	var viewport := get_viewport()
	if viewport.gui_get_hovered_control() != null and Input.mouse_mode != Input.MOUSE_MODE_CAPTURED:
		_click = false
		hide()
		return
	var rect := viewport.get_visible_rect()
	var point := rect.get_center() if Input.mouse_mode == Input.MOUSE_MODE_CAPTURED else viewport.get_mouse_position()
	if _click:
		var hit := caption_at(camera, point, true) if rect.has_point(point) else ""
		_pinned = "" if hit == _pinned else hit
		_pinned_at = point
		_click = false
	if not _pinned.is_empty():
		present(_pinned, _pinned_at, rect)
		return
	present(caption_at(camera, point) if rect.has_point(point) else "", point, rect)

func present(text: String, point: Vector2, viewport: Rect2) -> void:
	if text.is_empty():
		hide()
		return
	var sections := text.split("\n", true, 1)
	_heading.text = sections[0]
	_details.text = sections[1] if sections.size() > 1 else ""
	reset_size()
	var far_corner := (viewport.end - size - Vector2(6, 6)).max(viewport.position)
	position = (point + Vector2(16, 20)).clamp(viewport.position, far_corner)
	show()
