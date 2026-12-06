extends RefCounted

const FINISHES := {
	"aidc-demo-cdu": Color("#363636"),
	"aidc-demo-rack-frame": Color("#292929"),
	"aidc-demo-chassis": Color("#a3a39f"),
	"aidc-demo-coated-panel": Color("#303030"),
}
const LED := "aidc-rack-status-led"
const CDU_DISPLAY := "aidc-cdu-display"
const LED_GAIN := 2.2
const STATUS_LED_PREFIX := "aidc-equipment-status-led-"
const STATUS_LED_PHASES := 8
const PORT_LED_PHASE_START := STATUS_LED_PHASES * 2
const INTERIOR_STRIPS := {
	"aidc-rack-interior-light-left": 1.0,
	"aidc-rack-interior-light-right": -1.0,
}
const RACK_LIGHT_COLOR := Color("#f6f8ff")
const MAX_ACTIVE_STRIPS := 8
const INSPECTION_RANGE_M := 8.0
var paint: Array[Dictionary] = []
var indicators: Array[Dictionary] = []
var _status_time := 0.0
var _status_step := -1
var _leds_enabled := true
var _strip_sides: Dictionary = {}
var _fixtures: Array[Dictionary] = []
var _lights: Array[Light3D] = []
var _interior_enabled := false
var _next_update := 0.0
var _area := false

func bind(source_materials: Array, imported_materials: Array[Material]) -> void:
	for index: int in mini(source_materials.size(), imported_materials.size()):
		var name_: String = str(source_materials[index].get("name", ""))
		var material := imported_materials[index] as BaseMaterial3D
		if not material: continue
		if FINISHES.has(name_):
			paint.append({"material": material, "role": name_, "original": material.albedo_color})
		elif name_ == LED or name_ == CDU_DISPLAY or name_.begins_with(STATUS_LED_PREFIX):
			var phase := -1
			if name_ == LED: phase = index % STATUS_LED_PHASES
			elif name_.begins_with(STATUS_LED_PREFIX):
				phase = name_.trim_prefix(STATUS_LED_PREFIX).to_int() % (3 * STATUS_LED_PHASES)
			var gain := LED_GAIN if name_ == LED else 1.0
			indicators.append({"material": material, "enabled": material.emission_enabled, "energy": material.emission_energy_multiplier * gain, "phase": phase})
		elif INTERIOR_STRIPS.has(name_):
			material.emission = RACK_LIGHT_COLOR
			material.emission_energy_multiplier = 0.45
			_strip_sides[material] = INTERIOR_STRIPS[name_]

func apply(demo_finish: bool, rack_leds: bool) -> void:
	_leds_enabled = rack_leds
	_status_step = -1
	for binding: Dictionary in paint:
		binding.material.albedo_color = FINISHES[binding.role] if demo_finish else binding.original
	for binding: Dictionary in indicators:
		binding.material.emission_enabled = rack_leds and binding.enabled
		binding.material.emission_energy_multiplier = binding.energy

func update_status_leds(delta: float) -> void:
	if not _leds_enabled or indicators.is_empty(): return
	_status_time += delta
	var step := int(_status_time * 20.0)
	if step == _status_step: return
	_status_step = step
	for binding: Dictionary in indicators:
		var phase: int = binding.phase
		if phase < 0 or not binding.enabled: continue
		var port_led := phase >= PORT_LED_PHASE_START
		var period := 0.8 if port_led else (1.75 if phase < STATUS_LED_PHASES else 3.2)
		var t := fposmod(float(step) / (20.0 * period) + float(phase % STATUS_LED_PHASES) / STATUS_LED_PHASES, 1.0)
		var pulse := 1.0 - smoothstep(0.14, 0.29, t)
		binding.material.emission_energy_multiplier = binding.energy * ((0.33 if port_led else 0.11) + 2.06 * pulse)

func configure_interior_lights(imported: Node3D) -> void:
	if _strip_sides.is_empty(): return
	_area = RenderingServer.get_current_rendering_method() == "forward_plus" and ClassDB.class_exists("AreaLight3D")
	for node: Node in imported.find_children("*", "MeshInstance3D", true, false):
		var mesh := node as MeshInstance3D
		if not mesh.mesh or mesh.mesh.get_surface_count() != 1: continue
		var material := mesh.get_active_material(0)
		if not _strip_sides.has(material): continue
		var bounds := mesh.get_aabb()
		var inward: float = _strip_sides[material]
		var origin := mesh.to_global(bounds.get_center() + Vector3(inward * 0.025, 0, -0.02))
		var aim := (mesh.global_basis * Vector3(inward, 0, 0.60)).normalized()
		_fixtures.append({"origin": origin, "aim": aim, "height": bounds.size.y * mesh.global_basis.y.length()})
	var lights_per_strip := 1 if _area else 2
	for i: int in mini(_fixtures.size(), MAX_ACTIVE_STRIPS) * lights_per_strip:
		var light: Light3D = ClassDB.instantiate("AreaLight3D") if _area else SpotLight3D.new()
		light.name = "RackInteriorLight%d" % i
		light.light_color = RACK_LIGHT_COLOR
		light.light_energy = 0.72 if _area else 0.40
		light.light_bake_mode = Light3D.BAKE_DISABLED
		light.hide()
		if _area:
			light.set("area_range", 1.05)
			light.set("area_normalize_energy", true)
		else:
			light.set("spot_range", 1.3)
			light.set("spot_angle", 56.0)
		imported.add_child(light)
		_lights.append(light)

func has_interior_lights() -> bool:
	return not _fixtures.is_empty()

func set_interior_lights(enabled: bool, camera_position: Vector3) -> void:
	_interior_enabled = enabled
	for material: BaseMaterial3D in _strip_sides:
		material.emission_enabled = enabled
	_next_update = 0.0
	if enabled:
		update_interior_lights(0.0, camera_position)
	else:
		for light: Light3D in _lights: light.hide()

func update_interior_lights(delta: float, camera_position: Vector3) -> void:
	if not _interior_enabled or _lights.is_empty(): return
	_next_update -= delta
	if _next_update > 0.0: return
	_next_update = 0.2
	var nearby: Array[Dictionary] = []
	for fixture: Dictionary in _fixtures:
		var origin: Vector3 = fixture.origin
		var distance := camera_position.distance_squared_to(origin)
		if distance <= INSPECTION_RANGE_M * INSPECTION_RANGE_M:
			nearby.append({"fixture": fixture, "distance": distance})
	nearby.sort_custom(func(a: Dictionary, b: Dictionary) -> bool: return a.distance < b.distance)
	var slot := 0
	for i: int in mini(nearby.size(), MAX_ACTIVE_STRIPS):
		var fixture: Dictionary = nearby[i].fixture
		var origin: Vector3 = fixture.origin
		var height: float = fixture.height
		var aim: Vector3 = fixture.aim
		if _area:
			_lights[slot].set("area_size", Vector2(0.03, height))
			_place_light(_lights[slot], origin, aim)
			slot += 1
		else:
			for offset: float in [-0.24, 0.24]:
				_place_light(_lights[slot], origin + Vector3.UP * height * offset, aim)
				slot += 1
	for i: int in range(slot, _lights.size()): _lights[i].hide()

func _place_light(light: Light3D, origin: Vector3, aim: Vector3) -> void:
	light.global_position = origin
	light.look_at(origin + aim)
	light.show()

func summary(demo_finish: bool, rack_leds: bool) -> Dictionary:
	return {"demo_finish": demo_finish, "rack_leds": rack_leds, "finish_materials": paint.size(), "led_materials": indicators.size()}
