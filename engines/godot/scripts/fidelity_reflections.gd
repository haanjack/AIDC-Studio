extends Node3D
## Bounded, camera-local static cubemaps. A moving camera selects fixed volumes, never moves probes.
const Analysis = preload("res://scripts/fidelity_analysis.gd")
const Contract = preload("res://scripts/fidelity_contract.gd")
const SETTLE_FRAMES: int = 12
var mode: String = "local"
var budget: int = 2
var _volumes: Array = []
var _active: Dictionary = {}
var _wanted: Array[String] = []
var _queue: Array[String] = []
var _current: String = ""
var _remaining: int = 0
var _elapsed: float = 1.0
var _camera: Camera3D
var _high: bool = false
var _lod: float = 2.0
var _configured: bool = false
var _environment: Environment
var _renderer: String = "forward_plus"
var captures_started: int = 0
var selection_changes: int = 0

func configure(data: Dictionary, view: Camera3D, environment: Environment = null) -> void:
	_volumes = data.get("volumes",[]).duplicate(true); _camera = view; _environment = environment

static func configure_ambient(probe: ReflectionProbe, environment: Environment, renderer: String) -> Dictionary:
	# On the verified Compatibility backend, environment-mode probes suppress colour
	# ambient light. Keep that same declared source explicitly on both hall/local probes.
	var explicit_colour: bool = renderer == "gl_compatibility" and environment != null and environment.ambient_light_source == Environment.AMBIENT_SOURCE_COLOR
	probe.ambient_mode = ReflectionProbe.AMBIENT_COLOR if explicit_colour else ReflectionProbe.AMBIENT_ENVIRONMENT
	if explicit_colour:
		probe.ambient_color = environment.ambient_light_color
		probe.ambient_color_energy = environment.ambient_light_energy
	return {"mode":"environment_color" if explicit_colour else "environment", "color":var_to_array(Vector3(probe.ambient_color.r,probe.ambient_color.g,probe.ambient_color.b)), "energy":probe.ambient_color_energy}

func set_quality(quality: String, lod_threshold: float, renderer: String) -> void:
	_high = quality == "high" and renderer == "forward_plus"
	_renderer = renderer
	budget = (4 if _high else 2) if renderer == "forward_plus" else 1
	_lod = lod_threshold; _configured = true; refresh()

func set_mode(value: String) -> void:
	mode = value; refresh()

func refresh() -> void:
	for probe: ReflectionProbe in _active.values(): probe.free()
	_active.clear(); _wanted.clear(); _queue.clear(); _current = ""; _remaining = 0; _elapsed = 1.0

func _score(spec: Dictionary) -> float:
	var transform := Transform3D(Basis(Vector3.UP,float(spec.rotationYRad)),Contract.vector(spec.center))
	var point: Vector3 = transform.affine_inverse() * _camera.global_position
	var half: Vector3 = Contract.vector(spec.size)/2.0
	var outside := Vector3(maxf(absf(point.x)-half.x,0),maxf(absf(point.y)-half.y,0),maxf(absf(point.z)-half.z,0))
	# Keep existing captures through small boundary movements; deterministic tie break uses source order.
	return maxf(0,outside.length()-(0.35 if _active.has(str(spec.id)) else 0.0)) + _camera.global_position.distance_to(Contract.vector(spec.capture))*.001

func _select() -> void:
	var ranked: Array = []
	if mode == "local":
		for spec: Dictionary in _volumes:
			var score: float = _score(spec)
			if score < 12.0: ranked.append({"id":str(spec.id),"score":score})
		ranked.sort_custom(func(a: Dictionary,b: Dictionary)->bool: return a.score < b.score if a.score != b.score else a.id < b.id)
	var wanted: Array[String] = []
	for i: int in mini(budget,ranked.size()): wanted.append(ranked[i].id)
	# Ranking can change while the selected set remains identical. Keep cached cubemaps in that case.
	var old: Array[String] = _wanted.duplicate(); old.sort()
	var sorted: Array[String] = wanted.duplicate(); sorted.sort()
	if old == sorted: return
	selection_changes += 1; _wanted = wanted
	for id: String in _active.keys():
		if id not in _wanted:
			_active[id].free(); _active.erase(id)
			if _current == id: _current = ""; _remaining = 0
	_queue.clear()
	for id: String in _wanted:
		if not _active.has(id): _queue.append(id)

func tick(delta: float) -> void:
	if not _configured or not is_instance_valid(_camera): return
	_elapsed += delta
	if _elapsed >= .35:
		_elapsed = 0.0; _select()
	if not _current.is_empty():
		_remaining -= 1
		if _remaining > 0: return
		_current = ""
	if _queue.is_empty(): return
	var id: String = _queue.pop_front()
	var spec: Dictionary = {}
	for candidate: Dictionary in _volumes:
		if candidate.id == id: spec = candidate; break
	var probe := ReflectionProbe.new(); probe.name = "LocalReflection_"+str(captures_started)
	probe.position = Contract.vector(spec.center); probe.rotation.y = float(spec.rotationYRad)
	probe.size = Contract.vector(spec.size)
	probe.origin_offset = probe.basis.inverse() * (Contract.vector(spec.capture)-probe.position)
	probe.interior = true; probe.box_projection = true; probe.blend_distance = .2
	probe.enable_shadows = _high; probe.max_distance = maxf(10.0,probe.size.length())
	probe.mesh_lod_threshold = _lod; probe.update_mode = ReflectionProbe.UPDATE_ONCE
	configure_ambient(probe,_environment,_renderer)
	Analysis.configure_probe(probe); add_child(probe); _active[id] = probe
	_current = id; _remaining = SETTLE_FRAMES; captures_started += 1

func busy() -> bool:
	return not _current.is_empty() or not _queue.is_empty() or (_configured and _elapsed >= .35)

func summary() -> Dictionary:
	var details: Array = []
	for id: String in _active:
		var probe: ReflectionProbe = _active[id]
		details.append({"id":id,"capture":var_to_array(probe.to_global(probe.origin_offset)),"size":var_to_array(probe.size),"lod_threshold_px":probe.mesh_lod_threshold,"capture_mask":probe.cull_mask,"shadows":probe.enable_shadows,"update_mode":"once","ambient_mode":probe.ambient_mode,"ambient_energy":probe.ambient_color_energy})
	return {"requested":mode,"effective":"local" if not _active.is_empty() else "hall","candidates":_volumes.size(),"budget":budget,"active":_active.size(),"pending":_queue.size()+(0 if _current.is_empty() else 1),"capture_settle_frames":SETTLE_FRAMES,"captures_started":captures_started,"selection_changes":selection_changes,"probes":details}

static func var_to_array(value: Vector3) -> Array:
	return [value.x,value.y,value.z]
