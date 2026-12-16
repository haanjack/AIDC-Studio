extends Node3D
## Actual desktop renderer. Capture mode refuses the headless/dummy rendering path.
## godot --path engines/godot --scene res://fidelity.tscn -- --handoff=<handoff.json>
## Additional user args: --quality=normal|high --capture=<png> --validate-only

const Contract = preload("res://scripts/fidelity_contract.gd")
const Batching = preload("res://scripts/fidelity_batching.gd")
const RackCutaway = preload("res://scripts/fidelity_rack_cutaway.gd")
const LOD = preload("res://scripts/fidelity_lod.gd")
const GI = preload("res://scripts/fidelity_gi.gd")
const Navigation = preload("res://scripts/fidelity_navigation.gd")
const Field = preload("res://scripts/fidelity_field.gd")
const Temperature = preload("res://scripts/fidelity_temperature.gd")
const Analysis = preload("res://scripts/fidelity_analysis.gd")
const Reflections = preload("res://scripts/fidelity_reflections.gd")
const Display = preload("res://scripts/fidelity_display.gd")
const Focus = preload("res://scripts/fidelity_focus.gd")
const Ambience = preload("res://scripts/fidelity_ambience.gd")
const Antialiasing = preload("res://scripts/fidelity_antialiasing.gd")
const Textures = preload("res://scripts/fidelity_textures.gd")
const Infrastructure = preload("res://scripts/fidelity_infrastructure.gd")
const Appearance = preload("res://scripts/fidelity_appearance.gd")
const EquipmentFinish = preload("res://scripts/fidelity_equipment_finish.gd")
const RackInspection = preload("res://scripts/fidelity_rack_inspection.gd")
const Flow = preload("res://scripts/fidelity_flow.gd")
const GPUFlow = preload("res://scripts/fidelity_gpu_flow.gd")

var manifest: Dictionary = {}
var imported: Node3D
var camera: Camera3D
var world: WorldEnvironment
var environment: Environment
var ui: CanvasLayer
var status_label: Label
var profile: String = "normal"
var features: Dictionary = {}
var statistics: Dictionary = {}
var cable_colors: Dictionary = {}
var cable_materials: Array[Dictionary] = []
var _cable_highlights: Dictionary = {}
var _cable_role_meshes: Dictionary = {}
var _cable_color_overrides: Array[Dictionary] = []
var _cable_end_tags: Array[Label3D] = []
var _capture_path: String = ""
var _validate_only: bool = false
var _capturing: bool = false
var _ready_usec: int = 0
var _previous_usec: int = 0
var _warmup_frames: int = 0
var _sample_started_usec: int = 0
var _warmup_elapsed_ms: float = 0.0
var _wall_ms: Array[float] = []
var _gpu_ms: Array[float] = []
var _cpu_ms: Array[float] = []
var _initial_camera: Dictionary = {}
var _gi_requested: String = "auto"
const EFFECT_MODES = ["auto", "on", "off"]
var _effect_modes: Dictionary = {"ssr": "auto", "ssil": "auto"}
var _equipment_finish := EquipmentFinish.new()
var _demo_finish := true
var _rack_leds := true
var _rack_interior_lights := false
var _demo_finish_control: CheckButton
var _rack_led_control: CheckButton
var _rack_interior_control: CheckButton
var _rack_inspection: PanelContainer
var _gi_subdivisions: int = 128
var _gi_cache_directory: String = "user://gi-cache"
var _gi_preparing: bool = false
var _gi_record: Dictionary = {}
var _gi_bounds: AABB
var _resolved_lights: Array = []
var _voxel: VoxelGI
var _reflection: ReflectionProbe
var _reflections: Node3D
var _reflection_mode: String = "local"
var _reflection_options: OptionButton
var _tone_map: String = "auto"
var _exposure_ev: float = 0.0
var _tone_options: OptionButton
var _exposure_control: SpinBox
var _display_record: Dictionary = {}
var _focus: RefCounted
var _focus_mode: String = "off"
var _focus_distance: float = 2.5
var _focus_strength: float = .025
var _focus_options: OptionButton
var _focus_distance_control: SpinBox
var _focus_strength_control: HSlider
var _ambience: Node
var _ambience_mode: String = "off"
var _ambience_volume: float = 35.0
var _ambience_options: OptionButton
var _ambience_volume_control: HSlider
var _quality_options: OptionButton
var _gi_options: OptionButton
var _light_gain: float = 1.0
var _light_gain_explicit:bool=false
var _appearance:RefCounted
var _appearance_directory:String="user://room-appearance"
var _light_signature:String=""
var _light_model_requested: String = "auto"
var _light_model_options: OptionButton
const LIGHT_MODELS = ["auto", "spot", "area"]
var _port_speed_issues: Array = []
var _unresolved_local_collectors: Array = []
var _tray_routing: Dictionary = {}
var _active_light_model: String = ""
var _light_specs: Array = []
var _light_nodes: Array[Light3D] = []
var _navigation: Node3D
var _walk_button: CheckButton
var _view_options: OptionButton
var _scale_options: OptionButton
var _render_scale: float = 1.0
var _aa_mode: String = "auto"
var _aa_record: Dictionary = {}
var _aa_options: OptionButton
var _textures:RefCounted=Textures.new()
var _texture_record:Dictionary={}
var _bridge_session: String = ""
var _bridge_state_path: String = ""
var _bridge_control_path: String = ""
var _bridge_sequence: int = 0
var _bridge_elapsed: float = 0.0
var _bridge_stale: bool = false
var _bridge_ready_pending: bool = false
var _field_path: String = ""
var _field_sha: String = ""
var _flow_count: int = 4000
var _flow: Node3D
var _flow_pause: CheckButton
var _flow_speed: OptionButton
var _flow_density: OptionButton
var _flow_label: Label
var _flow_backend: String = "auto"
var _flow_fallback: String = ""
var _view_requested: String = ""
var _mesh_lod_mode: String = "adaptive"
var _lod_record: Dictionary = {}
var _lod_options: OptionButton
var _batch_cell_m: float = 2.0
var _temperature: Node3D
var _section_options: OptionButton
var _section_position: SpinBox
var _section_opacity: HSlider
var _section_label: Label
var _section_sync: bool = false

func _ready() -> void:
	var handoff_path: String = ""
	for argument in OS.get_cmdline_user_args():
		if argument.begins_with("--handoff="): handoff_path = argument.trim_prefix("--handoff=")
		elif argument.begins_with("--quality="): profile = argument.trim_prefix("--quality=")
		elif argument.begins_with("--capture="): _capture_path = argument.trim_prefix("--capture=")
		elif argument.begins_with("--gi="): _gi_requested = argument.trim_prefix("--gi=")
		elif argument.begins_with("--ssr="): _effect_modes.ssr = argument.trim_prefix("--ssr=")
		elif argument.begins_with("--ssil="): _effect_modes.ssil = argument.trim_prefix("--ssil=")
		elif argument == "--original-finish": _demo_finish = false
		elif argument == "--rack-demo":
			_demo_finish = true
			_rack_leds = true
			_rack_interior_lights = true
		elif argument == "--rack-leds-off": _rack_leds = false
		elif argument == "--rack-interior-lights": _rack_interior_lights = true
		elif argument.begins_with("--gi-subdivisions="): _gi_subdivisions = argument.trim_prefix("--gi-subdivisions=").to_int()
		elif argument.begins_with("--gi-cache="): _gi_cache_directory = argument.trim_prefix("--gi-cache=")
		elif argument.begins_with("--light-gain="): _light_gain = argument.trim_prefix("--light-gain=").to_float(); _light_gain_explicit=true
		elif argument.begins_with("--appearance-settings="): _appearance_directory=argument.trim_prefix("--appearance-settings=")
		elif argument.begins_with("--light-model="): _light_model_requested = argument.trim_prefix("--light-model=")
		elif argument.begins_with("--render-scale="): _render_scale = argument.trim_prefix("--render-scale=").to_float()
		elif argument.begins_with("--anti-aliasing="): _aa_mode = argument.trim_prefix("--anti-aliasing=")
		elif argument.begins_with("--bridge-session="): _bridge_session = argument.trim_prefix("--bridge-session=")
		elif argument.begins_with("--bridge-state="): _bridge_state_path = argument.trim_prefix("--bridge-state=")
		elif argument.begins_with("--bridge-control="): _bridge_control_path = argument.trim_prefix("--bridge-control=")
		elif argument.begins_with("--field="): _field_path = argument.trim_prefix("--field=")
		elif argument.begins_with("--field-sha="): _field_sha = argument.trim_prefix("--field-sha=")
		elif argument.begins_with("--flow-count="): _flow_count = argument.trim_prefix("--flow-count=").to_int()
		elif argument.begins_with("--flow-backend="): _flow_backend = argument.trim_prefix("--flow-backend=")
		elif argument.begins_with("--view="): _view_requested = argument.trim_prefix("--view=")
		elif argument.begins_with("--mesh-lod="): _mesh_lod_mode = argument.trim_prefix("--mesh-lod=")
		elif argument.begins_with("--reflections="): _reflection_mode = argument.trim_prefix("--reflections=")
		elif argument.begins_with("--tone-map="): _tone_map = argument.trim_prefix("--tone-map=")
		elif argument.begins_with("--exposure-ev="):
			var number: String = argument.trim_prefix("--exposure-ev=")
			if not number.is_valid_float(): _failure("Exposure must be a finite number in EV"); return
			_exposure_ev = number.to_float()
		elif argument.begins_with("--dof="): _focus_mode = argument.trim_prefix("--dof=")
		elif argument.begins_with("--focus-m="):
			var number: String = argument.trim_prefix("--focus-m=")
			if not number.is_valid_float(): _failure("Focus distance must be a finite number"); return
			_focus_distance = number.to_float()
		elif argument.begins_with("--ambience="): _ambience_mode = argument.trim_prefix("--ambience=")
		elif argument.begins_with("--ambience-volume="):
			var number: String = argument.trim_prefix("--ambience-volume=")
			if not number.is_valid_float(): _failure("Ambience volume must be a finite number"); return
			_ambience_volume = number.to_float()
		elif argument == "--validate-only": _validate_only = true
	if profile not in ["normal", "high"]:
		_failure("Unknown quality profile"); return
	if _ambience_mode not in ["off","fans","cooling"] or not is_finite(_ambience_volume) or _ambience_volume < 0 or _ambience_volume > 100:
		_failure("Ambience must be off, fans or cooling; volume must be 0 to 100"); return
	if _focus_mode not in ["off","target","manual"] or not is_finite(_focus_distance) or _focus_distance < .2 or _focus_distance > 50:
		_failure("DOF must be off, target or manual; focus distance must be 0.2 to 50 m"); return
	if _tone_map not in ["auto","agx","aces"] or not is_finite(_exposure_ev) or _exposure_ev < -2 or _exposure_ev > 2:
		_failure("Tone map must be auto, agx or aces; exposure must be -2 to 2 EV"); return
	if _reflection_mode not in ["local","hall"]:
		_failure("Unknown reflection mode"); return
	if _mesh_lod_mode not in ["adaptive","full"]:
		_failure("Mesh detail must be adaptive or full"); return
	if _gi_requested not in ["auto", "ambient", "sdfgi", "voxel"] or _gi_subdivisions not in [64, 128, 256]:
		_failure("Invalid GI mode or subdivision count"); return
	if not is_finite(_light_gain) or _light_gain < 0.25 or _light_gain > 8.0:
		_failure("Light gain must be between 0.25 and 8"); return
	if _light_model_requested not in LIGHT_MODELS:
		_failure("Unknown light model"); return
	if _aa_mode not in Antialiasing.MODES:
		_failure("Invalid anti-aliasing mode"); return
	if _render_scale not in [0.5,0.75,1.0,1.25]:
		_failure("Render scale must be 0.5, 0.75, 1 or 1.25"); return
	if _flow_count not in [1000,4000,10000,20000]:
		_failure("Tracer density must be 1000, 4000, 10000 or 20000"); return
	if _flow_backend not in ["auto","cpu","gpu"]:
		_failure("Flow backend must be auto, cpu or gpu"); return
	if _effect_modes.ssr not in EFFECT_MODES or _effect_modes.ssil not in EFFECT_MODES:
		_failure("SSR and SSIL modes must be auto, on or off"); return
	_gi_cache_directory = ProjectSettings.globalize_path(_gi_cache_directory)
	var read: Dictionary = Contract.read_handoff(handoff_path)
	if not read.ok:
		_failure(str(read.error)); return
	manifest = read.manifest
	var port_issues: Dictionary = Contract.read_port_speed_issues(read.gltf.get("nodes",[]))
	if not port_issues.ok: _failure(str(port_issues.error)); return
	_port_speed_issues = port_issues.issues
	var collector_issues: Dictionary = Contract.read_unresolved_local_collectors(read.gltf.get("nodes",[]))
	if not collector_issues.ok: _failure(str(collector_issues.error)); return
	_unresolved_local_collectors = collector_issues.issues
	var tray_routing:Dictionary=Contract.read_tray_routing(read.gltf.get("nodes",[]))
	if not tray_routing.ok: _failure(str(tray_routing.error));return
	_tray_routing=tray_routing.summary
	if not _view_requested.is_empty() and not manifest.review.views.has(_view_requested):
		_failure("Unknown review viewpoint"); return
	cable_colors = read.cable_colors
	var document := GLTFDocument.new()
	var state := GLTFState.new()
	# Import the verified byte snapshot, not a second file read that could race a scene update.
	var error: Error = document.append_from_buffer(read.scene_bytes, read.scene_path.get_base_dir(), state)
	if error != OK:
		_failure("GLB import failed: %s" % error); return
	_texture_record=_textures.prepare(state.get_materials())
	if not _texture_record.failures.is_empty():
		_failure("Physical texture preparation failed: %s"%JSON.stringify(_texture_record.failures));return
	_lod_record = LOD.prepare(state)
	var scene: Node = document.generate_scene(state)
	if not scene is Node3D:
		if scene: scene.free()
		_failure("GLB did not produce a 3D scene"); return
	imported = scene as Node3D
	add_child(imported)
	# Runtime importer mesh conversion can leave stale entries in GLTFState's scene-node map.
	# Read metadata from the actual generated tree rather than dereferencing those entries.
	var identities: int = 0
	for source_node: Node in [imported] + imported.find_children("*", "Node", true, false):
		var extras: Variant = source_node.get_meta("extras", {})
		if extras is Dictionary and extras.has("equipmentId"): source_node.set_meta("equipmentId", str(extras.equipmentId))
		if source_node.has_meta("equipmentId"): identities += 1
		if extras is Dictionary and extras.get("aidcCableHighlights") is Dictionary:
			_cable_highlights = extras.aidcCableHighlights
	statistics = _inspect(imported)
	statistics.equipment_identity_nodes = identities
	var materials: Array[Material] = state.get_materials()
	_equipment_finish.bind(read.gltf.get("materials", []), materials)
	_equipment_finish.apply(_demo_finish, _rack_leds)
	for source_node: Dictionary in read.gltf.get("nodes", []):
		var role: String = str(source_node.get("extras", {}).get("aidcCableRole", ""))
		if role.is_empty() or not source_node.has("mesh"): continue
		for primitive: Dictionary in read.gltf.meshes[int(source_node.mesh)].get("primitives", []):
			var index: int = int(primitive.get("material", -1))
			if index < 0 or index >= materials.size() or not materials[index] is BaseMaterial3D:
				_failure("Coded cable material was lost during import"); return
			var colour: Color = (materials[index] as BaseMaterial3D).albedo_color
			cable_materials.append({"role": role, "material_index": index, "albedo_srgb": [colour.r, colour.g, colour.b]})
	statistics.source_meshes = read.gltf.get("meshes", []).size()
	statistics.source_materials = read.gltf.get("materials", []).size()
	statistics.source_images = read.gltf.get("images", []).size()
	statistics.lod = _lod_record
	statistics.texture_sampling = _texture_record
	if int(statistics.mesh_instances) < 1 or int(statistics.normal_mapped_materials) < 1:
		_failure("Detailed meshes or normal-map materials were lost"); return
	if _validate_only:
		var numerical: Dictionary = {}
		if not _field_path.is_empty():
			var checked: Dictionary = _read_field(_field_path,_field_sha)
			if not checked.ok: _failure(str(checked.error)); return
			numerical = {"validated":true,"sha256":checked.candidate.sha256,"input_sha256":checked.candidate.header.inputSha256,"grid":checked.candidate.header.grid}
		print(JSON.stringify({"schema": "aidc.godot-import/1", "validated": true, "rendered": false, "source_sha256": manifest.scene.sha256, "statistics": statistics,"field":numerical}))
		get_tree().quit(0); return
	if DisplayServer.get_name() == "headless" or RenderingServer.get_video_adapter_name().is_empty():
		_failure("Capture requires the actual desktop renderer; dummy rendering is not acceptance"); return
	var output_size := Vector2i(int(manifest.review.output.width), int(manifest.review.output.height))
	get_window().content_scale_size = output_size
	get_window().content_scale_mode = Window.CONTENT_SCALE_MODE_VIEWPORT
	var usable: Vector2i = DisplayServer.screen_get_usable_rect().size
	get_window().size = Vector2i(mini(output_size.x, int(usable.x * 0.9)), mini(output_size.y, int(usable.y * 0.9)))
	DisplayServer.window_set_vsync_mode(DisplayServer.VSYNC_DISABLED)
	_apply_render_scale(_render_scale)
	camera = Camera3D.new()
	camera.name = "ReviewCamera"
	camera.near = 0.02; camera.far = 150.0
	camera.keep_aspect = Camera3D.KEEP_HEIGHT
	add_child(camera); camera.make_current()
	_initial_camera = manifest.review.camera
	var initial_pose: Dictionary = _initial_camera.duplicate(true)
	if not _view_requested.is_empty(): initial_pose.merge(manifest.review.views[_view_requested],true)
	_apply_camera(initial_pose)
	_equipment_finish.configure_interior_lights(imported)
	_equipment_finish.set_interior_lights(_rack_interior_lights, camera.global_position)
	world = WorldEnvironment.new(); environment = Environment.new(); world.environment = environment
	add_child(world)
	_appearance=Appearance.new();_appearance.configure(imported,manifest.review,_appearance_directory,_capture_path.is_empty())
	if _light_gain_explicit:_appearance.settings.light_gain=_light_gain
	_light_gain=float(_appearance.settings.light_gain)
	_lighting()
	var batching: Dictionary = Batching.apply(imported,_batch_cell_m)
	for mesh: MeshInstance3D in imported.find_children("*", "MeshInstance3D", true, false):
		var extras: Dictionary = mesh.get_meta("extras", {}) if mesh.get_meta("extras", {}) is Dictionary else {}
		var role: String = str(extras.get("aidcCableRole", ""))
		if role.is_empty() or not mesh.visible: continue
		if not _cable_role_meshes.has(role): _cable_role_meshes[role] = []
		_cable_role_meshes[role].append(mesh)
	statistics.merge(_inspect(imported), true); statistics.batching = batching
	_navigation = Navigation.new(); add_child(_navigation)
	_navigation.configure(camera, imported, manifest)
	_navigation.enabled = _capture_path.is_empty()
	_focus = Focus.new(); _focus.configure(camera,RenderingServer.get_current_rendering_method())
	_ambience = Ambience.new(); add_child(_ambience)
	_ambience.set_volume(_ambience_volume); _ambience.set_mode(_ambience_mode)
	if not _field_path.is_empty():
		var loaded: Dictionary = await load_field(_field_path,_field_sha)
		if not loaded.ok:
			_failure(str(loaded.error)); return
	_build_ui()
	await _set_profile(profile)
	RenderingServer.viewport_set_measure_render_time(get_viewport().get_viewport_rid(), true)
	_ready_usec = Time.get_ticks_usec(); _previous_usec = _ready_usec
	print("AIDC native renderer: %s / %s" % [RenderingServer.get_current_rendering_method(), RenderingServer.get_video_adapter_name()])
	_bridge_ready_pending = not _bridge_session.is_empty()

func _read_field(path: String, expected_sha: String) -> Dictionary:
	if not FileAccess.file_exists(path): return {"ok": false, "error": "Numerical field file is missing"}
	var stream := FileAccess.open(path,FileAccess.READ)
	if not stream: return {"ok": false, "error": "Cannot read numerical field"}
	var size_: int = stream.get_length()
	if size_ < 16 or size_ > 268435456: return {"ok": false, "error": "Invalid numerical field file size"}
	var bytes: PackedByteArray = stream.get_buffer(size_); stream.close()
	var candidate := Field.new()
	var loaded: Dictionary = candidate.load_packet(bytes,expected_sha,str(manifest.scene.sha256))
	if not loaded.ok: return loaded
	var project: Dictionary = manifest.review.get("project",{})
	if candidate.header.projectId != project.get("id") or candidate.header.hallId != project.get("hallId"): return {"ok": false, "error": "Field project/hall mismatch"}
	var analysis: Dictionary = manifest.get("analysis",{})
	if not analysis.is_empty():
		for key: String in ["projectId","hallId","inputSha256","solverVersion","caseKind"]:
			if candidate.header.get(key) != analysis.get(key): return {"ok":false,"error":"Field does not match selected scene analysis"}
		var inputs: Dictionary = JSON.parse_string(candidate.header.inputsJSON)
		if inputs.get("options",{}).get("overrides",{}).get("containment","as-designed") != analysis.containment: return {"ok":false,"error":"Field containment does not match scene"}
	return {"ok":true,"candidate":candidate}

func load_field(path: String, expected_sha: String) -> Dictionary:
	var checked: Dictionary = _read_field(path,expected_sha)
	if not checked.ok: return checked
	var candidate: Field = checked.candidate
	var use_gpu: bool = _flow_backend != "cpu" and RenderingServer.get_current_rendering_method() in ["forward_plus","mobile"]
	if _flow_backend == "gpu" and not use_gpu: return {"ok":false,"error":"GPU field integration requires Forward+ or Mobile"}
	_flow_fallback = "" if use_gpu or _flow_backend == "cpu" else "RenderingDevice unavailable; using CPU reference"
	var flow: Node3D = GPUFlow.new() if use_gpu else Flow.new()
	var prepared: Dictionary = flow.configure(candidate,_flow_count)
	if not prepared.ok: flow.free(); return prepared
	if _flow: _flow.free()
	_flow = flow; add_child(_flow)
	if use_gpu:
		var began: int = Time.get_ticks_msec()
		while not flow.gpu_ready and flow.gpu_error.is_empty() and Time.get_ticks_msec()-began < 15000: await get_tree().process_frame
		if not flow.gpu_ready:
			var reason: String = flow.gpu_error if not flow.gpu_error.is_empty() else "GPU field initialization timed out"
			flow.free(); _flow = null
			if _flow_backend == "gpu": return {"ok":false,"error":reason}
			_flow_fallback = reason
			flow = Flow.new(); prepared = flow.configure(candidate,_flow_count)
			if not prepared.ok: flow.free(); return prepared
			_flow = flow; add_child(flow)
	if _bridge_stale: _flow.paused = true; _flow.hide()
	if _temperature: _temperature.free()
	_temperature = Temperature.new(); add_child(_temperature); _temperature.configure(candidate)
	_temperature.set_stale(_bridge_stale)
	return {"ok": true, "field": _flow.summary()}

func _bridge_ready() -> void:
	await RenderingServer.frame_post_draw
	var first_frame: Image = get_viewport().get_texture().get_image()
	if first_frame.is_empty():
		_failure("Native renderer did not produce an image"); return
	if first_frame.save_png(_bridge_state_path.get_base_dir().path_join("initial.png")) != OK:
		_failure("Native renderer could not retain the first frame"); return
	_bridge_state("ready", {"rendered": true, "processId": OS.get_process_id(), "renderer": RenderingServer.get_current_rendering_method(), "adapter": RenderingServer.get_video_adapter_name(), "output": [first_frame.get_width(), first_frame.get_height()], "statistics": statistics, "port_speed_issues":_port_speed_issues, "unresolved_local_collectors":_unresolved_local_collectors, "tray_routing":_tray_routing, "display":_display_record, "antialiasing":_aa_record, "focus":_focus.summary(), "ambience":_ambience.summary(), "reflections":_reflections.summary(), "field":_flow.summary() if _flow else {},"temperature_section":_temperature.summary() if _temperature else {}})

func _bridge_state(phase: String, extra: Dictionary = {}) -> void:
	if _bridge_state_path.is_empty() or _bridge_session.is_empty(): return
	var value := {"schema": "aidc.native-state/1", "sessionId": _bridge_session, "sourceSha256": manifest.get("scene", {}).get("sha256", ""), "phase": phase}
	if _appearance:value.room_appearance=_appearance.summary()
	if manifest.has("infrastructure"):value.infrastructure=Infrastructure.summary(manifest.infrastructure)
	value.merge(extra, true)
	var temp: String = _bridge_state_path + ".tmp"
	_write_json(temp, value)
	if DirAccess.rename_absolute(temp, _bridge_state_path) != OK: push_error("AIDC: could not publish native state")

func _bridge_poll(delta: float) -> void:
	if _bridge_control_path.is_empty(): return
	_bridge_elapsed += delta
	if _bridge_elapsed < 0.2: return
	_bridge_elapsed = 0.0
	if not FileAccess.file_exists(_bridge_control_path): return
	var command: Variant = JSON.parse_string(FileAccess.get_file_as_string(_bridge_control_path))
	if not command is Dictionary or command.get("schema") != "aidc.native-control/1" or command.get("sessionId") != _bridge_session: return
	var sequence: int = int(command.get("sequence", 0))
	if sequence <= _bridge_sequence: return
	_bridge_sequence = sequence
	match command.get("kind"):
		"close":
			_bridge_state("closed", {"rendered": false})
			get_tree().quit(0)
		"stale":
			_bridge_stale = true
			if _flow: _flow.paused = true; _flow.hide()
			if _temperature: _temperature.set_stale(true)
			_sync_temperature_ui()
			_bridge_state("stale", {"field":_flow.summary() if _flow else {},"field_visible":_flow.visible if _flow else false,"temperature_section":_temperature.summary() if _temperature else {}})

func _inspect(root: Node) -> Dictionary:
	var meshes: Array[Node] = root.find_children("*", "GeometryInstance3D", true, false)
	var materials := {}
	var count_normal: int = 0
	var count_roughness: int = 0
	var triangles: int = 0
	var instances: int = 0; var batches: int = 0; var mesh_nodes: int = 0
	for node: Node in meshes:
		if not node is MeshInstance3D and not node is MultiMeshInstance3D: continue
		var instance := node as GeometryInstance3D
		instance.gi_mode = GeometryInstance3D.GI_MODE_STATIC
		var mesh: Mesh; var copies: int = 1
		if node is MeshInstance3D: mesh = (node as MeshInstance3D).mesh
		else:
			var multi := (node as MultiMeshInstance3D).multimesh
			if not multi: continue
			mesh = multi.mesh; copies = multi.instance_count; batches += 1
		if not mesh: continue
		instances += copies; mesh_nodes += 1
		for surface in range(mesh.get_surface_count()):
			if mesh is ArrayMesh:
				var array_mesh := mesh as ArrayMesh
				var indices: int = array_mesh.surface_get_array_index_len(surface)
				if array_mesh.surface_get_primitive_type(surface) == Mesh.PRIMITIVE_TRIANGLES:
					triangles += int((indices if indices > 0 else array_mesh.surface_get_array_len(surface)) / 3) * copies
			var material: Material = (node as MeshInstance3D).get_active_material(surface) if node is MeshInstance3D else (instance.material_override if instance.material_override else mesh.surface_get_material(surface))
			if not material or materials.has(material.get_instance_id()): continue
			materials[material.get_instance_id()] = true
			if material is BaseMaterial3D:
				var base := material as BaseMaterial3D
				if base.normal_enabled and base.normal_texture: count_normal += 1
				if base.roughness_texture: count_roughness += 1
	return {"mesh_instances": instances, "mesh_nodes": mesh_nodes, "multimesh_batches": batches, "triangles": triangles, "materials": materials.size(), "normal_mapped_materials": count_normal, "roughness_mapped_materials": count_roughness}

func _apply_camera(pose: Dictionary) -> void:
	camera.fov = float(pose.verticalFovDeg)
	camera.near = float(pose.get("nearM", 0.02)); camera.far = float(pose.get("farM", 150.0))
	camera.position = Contract.vector(pose.position)
	camera.look_at(Contract.vector(pose.target), Contract.vector(pose.get("up", [0, 1, 0])))
	if _navigation: _navigation.adopt_pose(pose)

func _lighting() -> void:
	# Preserve the renderer-neutral sources; geometry and camera do not change with quality.
	var xs: Array = [-1.2, 1.2]; var zs: Array = [-1.7, -0.7, 0.3]
	var ceiling: float = 3.12
	var probe_position := Vector3(0.0, 1.5, -0.5); var probe_size := Vector3(9.0, 4.0, 8.0)
	if manifest.review.get("representation") == "project-hall":
		var bounds: Dictionary = manifest.review.project.bounds
		ceiling = float(bounds.height) - 0.2
		xs.clear(); zs.clear()
		var nx: int = clampi(int(ceil(float(bounds.width) / 8.0)), 1, 6)
		var nz: int = clampi(int(ceil(float(bounds.depth) / 8.0)), 1, 6)
		for i in range(nx): xs.append(float(bounds.width) * (i + 0.5) / nx)
		for i in range(nz): zs.append(-float(bounds.depth) * (i + 0.5) / nz)
		probe_size = Vector3(float(bounds.width) + 0.5, float(bounds.height) + 0.5, float(bounds.depth) + 0.5)
		probe_position = Vector3(float(bounds.width) / 2.0, float(bounds.height) / 2.0, -float(bounds.depth) / 2.0)
	if not manifest.room.is_empty():
		probe_size = Contract.vector(manifest.room.max) - Contract.vector(manifest.room.min)
		probe_position = (Contract.vector(manifest.room.max) + Contract.vector(manifest.room.min)) / 2.0
	var lights: Array = manifest.lighting.get("lights", [])
	if lights.is_empty():
		for x in xs:
			for z in zs: lights.append({"position": [float(x), ceiling, float(z)], "color": "#e6f2ff", "energy": 3.0, "rangeM": maxf(9.0, ceiling * 2.0), "angleDeg": 64.0})
	_light_specs = lights
	_build_lights(profile)
	var probe := ReflectionProbe.new()
	probe.name = "AisleReflectionProbe"
	probe.position = probe_position
	probe.size = probe_size
	probe.interior = true; probe.box_projection = true
	Analysis.configure_probe(probe)
	probe.update_mode = ReflectionProbe.UPDATE_ONCE
	add_child(probe)
	_reflection = probe
	_reflections = Reflections.new(); add_child(_reflections)
	_reflections.mode = _reflection_mode
	_reflections.configure(manifest.get("reflections",{}),camera,environment)
	_gi_bounds = AABB(probe_position - probe_size / 2.0, probe_size).grow(0.35)

func _build_lights(quality: String) -> void:
	var available: bool = RenderingServer.get_current_rendering_method() == "forward_plus" and ClassDB.class_exists("AreaLight3D")
	var model: String = "area" if available and (_light_model_requested == "area" or (_light_model_requested == "auto" and quality == "high")) else "spot"
	var signature:String=JSON.stringify([model,_light_gain,_appearance.settings.light_color])
	if signature==_light_signature:return
	_light_signature=signature
	for light: Light3D in _light_nodes: light.free()
	_light_nodes.clear(); _resolved_lights.clear(); _active_light_model = model
	for spec: Dictionary in _light_specs:
		var area: bool = model == "area" and spec.has("widthM") and spec.has("depthM")
		var light: Light3D = ClassDB.instantiate("AreaLight3D") if area else SpotLight3D.new()
		light.position = Contract.vector(spec.position); light.rotation_degrees.x = -90.0
		var color_:String=_appearance.light_color(str(spec.color))
		light.light_color = Color(color_); light.light_energy = float(spec.get("areaEnergy",spec.energy) if area else spec.energy) * _light_gain
		light.shadow_enabled = true
		var resolved := {"type": "area" if area else "spot", "position": spec.position, "color": color_, "energy": light.light_energy, "indirect_energy": light.light_indirect_energy, "range": spec.rangeM, "shadow": true}
		if area:
			light.set("area_size", Vector2(float(spec.widthM), float(spec.depthM)))
			light.set("area_range", float(spec.rangeM)); light.set("area_attenuation", 1.0)
			light.set("area_normalize_energy", true); light.light_size = 0.12
			var dimensions: Vector2 = light.get("area_size")
			resolved.merge({"size": [dimensions.x, dimensions.y], "range": light.get("area_range"), "attenuation": light.get("area_attenuation"), "normalize_energy": light.get("area_normalize_energy"), "shadow_size": light.light_size})
		else:
			var spot := light as SpotLight3D
			spot.spot_range = float(spec.rangeM); spot.spot_angle = float(spec.angleDeg); spot.spot_attenuation = 0.7
			resolved.merge({"range": spot.spot_range,"angle": spot.spot_angle, "attenuation": spot.spot_attenuation, "shadow_size": light.light_size})
		light.light_bake_mode = Light3D.BAKE_DYNAMIC
		add_child(light); _light_nodes.append(light)
		if spec.has("target") or spec.has("up"):
			var target: Vector3 = Contract.vector(spec.target) if spec.has("target") else light.global_position+Vector3.DOWN
			var direction: Vector3 = target - light.global_position
			var up: Vector3 = Contract.vector(spec.up) if spec.has("up") else (Vector3.FORWARD if absf(direction.normalized().dot(Vector3.UP)) > 0.99 else Vector3.UP)
			light.look_at(target, up)
		var aim: Vector3 = -light.global_basis.z
		var right: Vector3 = light.global_basis.x; var resolved_up: Vector3 = light.global_basis.y
		var position_: Vector3 = light.global_position
		resolved.merge({"position": [position_.x,position_.y,position_.z],"direction": [aim.x, aim.y, aim.z], "right": [right.x,right.y,right.z], "up": [resolved_up.x,resolved_up.y,resolved_up.z], "bake_mode": light.light_bake_mode})
		_resolved_lights.append(resolved)

func _request_light_model(value: String) -> void:
	if value not in LIGHT_MODELS or _gi_preparing or not _capture_path.is_empty(): return
	_light_model_requested = value
	await _set_profile(profile)

func _request_room_appearance(value:Dictionary)->void:
	if _gi_preparing or not _capture_path.is_empty() or not _appearance.set_settings(value):return
	_light_gain=float(_appearance.settings.light_gain)
	await _set_profile(profile)
	var saved:bool=_appearance.save();_appearance.sync_ui()
	if not saved and not _appearance.controls.is_empty():_appearance.controls.status.text="Style applied, but could not save it."
	features.room_appearance=_appearance.summary()

func _set_profile(value: String) -> void:
	if _gi_preparing: return
	_gi_preparing = true
	if _appearance:_appearance.set_locked(true)
	if _quality_options: _quality_options.disabled = true
	if _gi_options: _gi_options.disabled = true
	_lock_equipment_finish(true)
	if _light_model_options: _light_model_options.disabled = true
	profile = value
	_build_lights(value)
	var advanced: bool = RenderingServer.get_current_rendering_method() == "forward_plus"
	var high: bool = value == "high" and advanced
	var effective: String = ("sdfgi" if high else "ambient") if _gi_requested == "auto" else _gi_requested
	if not advanced: effective = "ambient"
	environment.background_mode = Environment.BG_COLOR
	environment.background_color = Color(0.025, 0.032, 0.043)
	environment.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	environment.ambient_light_color = Color(0.60, 0.66, 0.74)
	environment.ambient_light_energy = 0.10 if high else 0.28
	var reflection_ambient: Dictionary = Reflections.configure_ambient(_reflection,environment,RenderingServer.get_current_rendering_method())
	environment.glow_enabled = advanced
	_display_record = Display.apply(environment,_tone_map,_exposure_ev,RenderingServer.get_current_rendering_method())
	environment.ssao_enabled = advanced
	environment.ssao_radius = 0.20; environment.ssao_intensity = 1.4
	environment.ssil_enabled = _effect_enabled("ssil", advanced, high); environment.ssil_radius = 2.0; environment.ssil_intensity = 0.5
	environment.ssr_enabled = _effect_enabled("ssr", advanced, high); environment.ssr_max_steps = 48
	environment.sdfgi_enabled = effective == "sdfgi"; environment.sdfgi_use_occlusion = true
	environment.sdfgi_read_sky_light = false
	environment.sdfgi_bounce_feedback = 0.3; environment.sdfgi_cascades = 4
	environment.sdfgi_min_cell_size = 0.15
	var input: Dictionary = GI.descriptor(manifest.scene.sha256, _resolved_lights, _gi_bounds, _gi_subdivisions, Engine.get_version_info())
	input.asset_texture_signature=_texture_record.signature
	if _appearance and not _appearance.gi_signature().is_empty():input.room_surface_override=_appearance.gi_signature()
	var equipment_look := _equipment_finish.summary(_demo_finish, _rack_leds)
	if not _equipment_finish.paint.is_empty() or not _equipment_finish.indicators.is_empty():
		input.equipment_finish = equipment_look.duplicate()
		if _demo_finish: input.equipment_finish.palette = _equipment_finish.FINISHES
	if effective == "voxel" and (not _voxel or _gi_record.get("key") != GI.cache_key(input)):
		if _voxel: _voxel.free(); _voxel = null
		if status_label: status_label.text = "Preparing static VoxelGI…"
		await RenderingServer.frame_post_draw
		var prepared: Dictionary = GI.prepare(imported, self, input, _gi_cache_directory)
		if not prepared.ok:
			_failure(str(prepared.error)); return
		_voxel = prepared.node; _gi_record = prepared.record
		if int(_gi_record.baked_instances) > 0 and int(_gi_record.baked_instances) != int(statistics.mesh_instances):
			_failure("Voxel bake geometry differs from imported physical instance count"); return
	if _voxel: _voxel.visible = effective == "voxel"
	_texture_record.sampling=_textures.apply_quality(get_viewport(),value,RenderingServer.get_current_rendering_method())
	features = {"requested_profile": value, "renderer": RenderingServer.get_current_rendering_method(), "advanced_available": advanced, "fallback": (not advanced and (value == "high" or _gi_requested in ["sdfgi", "voxel"])) or bool(_display_record.fallback), "tone_mapper": "AgX" if _display_record.effective == "agx" else "ACES", "display":_display_record, "glow": environment.glow_enabled, "ssao": environment.ssao_enabled, "ssil": environment.ssil_enabled, "ssr": environment.ssr_enabled, "sdfgi": environment.sdfgi_enabled, "voxelgi": effective == "voxel", "gi_requested": _gi_requested, "gi_effective": effective, "reflection_probe": true, "gi_bake": _gi_record.get("state", "not-required") if effective == "voxel" else "not-required"}
	features.texture_sampling=_texture_record
	features.render_effect_modes = _effect_modes.duplicate()
	features.reflection_ambient=reflection_ambient
	features.light_model_requested = _light_model_requested
	features.port_speed_issues = _port_speed_issues.duplicate(true)
	features.unresolved_local_collectors = _unresolved_local_collectors.duplicate(true)
	features.tray_routing = _tray_routing.duplicate(true)
	features.infrastructure = Infrastructure.summary(manifest.get("infrastructure",{}))
	features.room_appearance=_appearance.summary()
	features.equipment_finish = equipment_look
	features.display_fallback = _display_record.fallback
	features.area_lights = _resolved_lights.filter(func(light: Dictionary) -> bool: return light.type == "area").size()
	features.spot_lights = _resolved_lights.size() - int(features.area_lights)
	features.light_model_fallback = _light_model_requested == "area" and int(features.area_lights) == 0
	_apply_antialiasing()
	_apply_focus()
	features.analysis_layer = Analysis.LAYER; features.reflection_capture_mask = _reflection.cull_mask
	_apply_mesh_lod(_mesh_lod_mode)
	# A one-shot probe captured before a GI change would retain stale reflections.
	_reflection.update_mode = ReflectionProbe.UPDATE_ALWAYS
	await RenderingServer.frame_post_draw
	_reflection.update_mode = ReflectionProbe.UPDATE_ONCE
	_gi_preparing = false
	if _appearance:_appearance.set_locked(not _capture_path.is_empty())
	if _quality_options: _quality_options.disabled = not _capture_path.is_empty()
	if _light_model_options: _light_model_options.disabled = not _capture_path.is_empty()
	if _gi_options: _gi_options.disabled = not advanced or not _capture_path.is_empty()
	_lock_equipment_finish(not _capture_path.is_empty())
	_ready_usec = Time.get_ticks_usec(); _previous_usec = _ready_usec
	_warmup_frames = 0; _sample_started_usec = 0
	_wall_ms.clear(); _gpu_ms.clear(); _cpu_ms.clear()

func _apply_render_scale(value: float) -> void:
	if value>1.0 and get_viewport().scaling_3d_mode==Viewport.SCALING_3D_MODE_FSR2:
		get_viewport().scaling_3d_mode=Viewport.SCALING_3D_MODE_BILINEAR
	get_viewport().scaling_3d_scale = value
	_render_scale = get_viewport().scaling_3d_scale
	_apply_antialiasing()
	# Resolution is a raster setting; it never changes the camera, geometry, GI key or solver.
	_ready_usec = Time.get_ticks_usec(); _previous_usec = _ready_usec
	_warmup_frames = 0; _sample_started_usec = 0
	_wall_ms.clear(); _gpu_ms.clear(); _cpu_ms.clear()

func _apply_antialiasing() -> void:
	_aa_record = Antialiasing.apply(get_viewport(),_aa_mode,profile,RenderingServer.get_current_rendering_method())
	# Keep features empty until scene initialization publishes its real readiness state.
	if not features.is_empty():
		features.antialiasing = _aa_record
		_refresh_fallback()
	if _aa_options:
		_aa_options.disabled = not _capture_path.is_empty()
		for mode: String in ["taa","fsr2"]: _aa_options.set_item_disabled(Antialiasing.MODES.find(mode),RenderingServer.get_current_rendering_method() != "forward_plus")
	_ready_usec = Time.get_ticks_usec(); _previous_usec = _ready_usec
	_warmup_frames = 0; _sample_started_usec = 0
	_wall_ms.clear(); _gpu_ms.clear(); _cpu_ms.clear()

func _apply_mesh_lod(value: String) -> void:
	_mesh_lod_mode = value
	LOD.apply(get_viewport(), value, profile)
	features.geometry_detail = value
	features.mesh_lod_threshold_px = get_viewport().mesh_lod_threshold
	if _reflection: _reflection.mesh_lod_threshold = get_viewport().mesh_lod_threshold
	if _reflections: _reflections.set_quality(profile,get_viewport().mesh_lod_threshold,RenderingServer.get_current_rendering_method())
	if _reflection and not _gi_preparing: _refresh_hall_reflection()
	_ready_usec = Time.get_ticks_usec(); _previous_usec = _ready_usec
	_warmup_frames = 0; _sample_started_usec = 0
	_wall_ms.clear(); _gpu_ms.clear(); _cpu_ms.clear()

func _refresh_hall_reflection() -> void:
	_reflection.update_mode = ReflectionProbe.UPDATE_ALWAYS
	await RenderingServer.frame_post_draw
	_reflection.update_mode = ReflectionProbe.UPDATE_ONCE

func _apply_display() -> void:
	_display_record = Display.apply(environment,_tone_map,_exposure_ev,RenderingServer.get_current_rendering_method())
	features.display = _display_record; features.tone_mapper = "AgX" if _display_record.effective == "agx" else "ACES"
	features.display_fallback = _display_record.fallback
	_refresh_fallback()
	_ready_usec = Time.get_ticks_usec(); _previous_usec = _ready_usec
	_warmup_frames = 0; _sample_started_usec = 0
	_wall_ms.clear(); _gpu_ms.clear(); _cpu_ms.clear()

func _refresh_fallback() -> void:
	features.fallback = (not bool(features.get("advanced_available",RenderingServer.get_current_rendering_method() == "forward_plus")) and (profile == "high" or _gi_requested in ["sdfgi","voxel"])) or bool(features.get("light_model_fallback",false)) or bool(_display_record.get("fallback",false)) or bool(_aa_record.get("fallback",false)) or (_focus != null and bool(_focus.summary().fallback))

func _apply_focus() -> void:
	_focus.apply(_focus_mode,_focus_distance,_focus_strength)
	_focus.tick(_navigation.target,_navigation.walking)
	features.focus = _focus.summary(); _refresh_fallback()
	if _focus_distance_control: _focus_distance_control.editable = _capture_path.is_empty() and _focus_mode == "manual" and _focus.enabled()
	if _focus_strength_control: _focus_strength_control.editable = _capture_path.is_empty() and _focus.enabled()
	_ready_usec = Time.get_ticks_usec(); _previous_usec = _ready_usec
	_warmup_frames = 0; _sample_started_usec = 0
	_wall_ms.clear(); _gpu_ms.clear(); _cpu_ms.clear()

var _infrastructure_outline: MeshInstance3D
var _cooling_overlay: Node3D
var _rack_cutaway: RefCounted

func _show_rack_cooling(paths: Array) -> void:
	if is_instance_valid(_cooling_overlay):
		_cooling_overlay.hide()
		_cooling_overlay.queue_free()
		_cooling_overlay = null
	if paths.is_empty():
		if _rack_cutaway: _rack_cutaway.clear()
		return
	if RenderingServer.get_current_rendering_method() == "forward_plus":
		if not _rack_cutaway:
			_rack_cutaway = RackCutaway.new()
			_rack_cutaway.index(imported)
		var rack_ids: Dictionary = {}
		for path: Dictionary in paths: rack_ids[path.connection.equipmentId] = true
		_rack_cutaway.show_racks(imported, rack_ids)
	_cooling_overlay = Infrastructure.cooling_overlay(paths)
	add_child(_cooling_overlay)

func _frame_rack_cooling(paths: Array) -> void:
	var bounds := AABB()
	var initialized := false
	var racks: Dictionary = {}
	for path: Dictionary in paths:
		racks[path.connection.equipmentId] = true
		for segment: Dictionary in path.get("upstream", []):
			if not initialized:
				bounds = AABB(segment.a, Vector3.ZERO)
				initialized = true
			bounds = bounds.expand(segment.a).expand(segment.b)
		for points: Array in [path.branch.points, path.connection.points, path.connection.get("manifoldPoints", [])]:
			for point: Dictionary in points:
				var world_point := Vector3(point.x, point.z, -point.y)
				bounds = bounds.expand(world_point) if initialized else AABB(world_point, Vector3.ZERO)
				initialized = true
	if initialized: _frame_infrastructure_bounds(bounds, true, Vector3(0.14, 1.0, -0.66) if racks.size() > 1 else Vector3.ZERO)

func _effect_enabled(effect: String, advanced: bool, high: bool) -> bool:
	var mode: String = _effect_modes[effect]
	return advanced and (mode == "on" or (mode == "auto" and high))

func _set_render_effect(effect: String, mode: String) -> void:
	_effect_modes[effect] = mode
	var enabled := _effect_enabled(effect, RenderingServer.get_current_rendering_method() == "forward_plus", profile == "high")
	environment.set(effect + "_enabled", enabled)
	features[effect] = enabled
	features.render_effect_modes = _effect_modes.duplicate()

func _add_render_effect_control(parent: VBoxContainer, label_text: String, effect: String) -> void:
	var options := OptionButton.new()
	for label: String in ["Automatic", "On", "Off"]: options.add_item(label_text + " · " + label)
	options.select(EFFECT_MODES.find(_effect_modes[effect]))
	options.disabled = RenderingServer.get_current_rendering_method() != "forward_plus" or not _capture_path.is_empty()
	options.item_selected.connect(func(index: int) -> void: _set_render_effect(effect, EFFECT_MODES[index]))
	parent.add_child(options)

func _lock_equipment_finish(locked: bool) -> void:
	if _demo_finish_control: _demo_finish_control.disabled = locked
	if _rack_led_control: _rack_led_control.disabled = locked
	if _rack_interior_control: _rack_interior_control.disabled = locked

func _set_equipment_finish(demo_finish: bool, rack_leds: bool) -> void:
	_demo_finish = demo_finish
	_rack_leds = rack_leds
	_equipment_finish.apply(demo_finish, rack_leds)
	await _set_profile(profile)

func _add_tray_preview_control(parent: VBoxContainer) -> void:
	var previews: Array[Node3D] = []
	for node: Node3D in imported.find_children("*", "Node3D", true, false):
		var extras: Variant = node.get_meta("extras", {})
		if extras is Dictionary and extras.has("aidcTrayRouting") and node.visible:
			previews.append(node)
	if previews.is_empty(): return
	var toggle := CheckButton.new()
	toggle.text = "Tray route preview"
	toggle.tooltip_text = "Show representative overhead routes. Handoffs to individual rack cables require a breakout map."
	toggle.button_pressed = true
	toggle.toggled.connect(func(on: bool) -> void:
		for node: Node3D in previews: node.visible = on
	)
	parent.add_child(toggle)

func _prepare_cable_purpose_colors() -> void:
	var materials: Dictionary = {}
	for role: String in _cable_role_meshes:
		if not cable_colors.has(role): continue
		var color := Color(cable_colors[role].color)
		for mesh: MeshInstance3D in _cable_role_meshes[role]:
			for surface in mesh.mesh.get_surface_count():
				var jacket := mesh.get_active_material(surface) as BaseMaterial3D
				if jacket == null: continue
				var key := "%s:%s" % [role, jacket.get_instance_id()]
				if not materials.has(key):
					var material := jacket.duplicate() as BaseMaterial3D
					material.albedo_color = color
					materials[key] = material
				_cable_color_overrides.append({"mesh": mesh, "surface": surface,
					"jacket": mesh.get_surface_override_material(surface), "purpose": materials[key]})

func _set_cable_purpose_colors(enabled: bool) -> void:
	for entry in _cable_color_overrides:
		(entry.mesh as MeshInstance3D).set_surface_override_material(
			entry.surface, entry.purpose if enabled else entry.jacket)

func _set_cable_highlight(role: String) -> void:
	for kind: String in _cable_role_meshes:
		for mesh: MeshInstance3D in _cable_role_meshes[kind]:
			mesh.visible = role.is_empty() or role == kind
	for label: Label3D in _cable_end_tags: label.queue_free()
	_cable_end_tags.clear()
	var example: Dictionary = _cable_highlights.get(role, {})
	for endpoint: Dictionary in example.get("ends", []):
		var p: Dictionary = endpoint.position
		var label := Label3D.new()
		label.text = "%s · %s\n%s · %s" % [endpoint.side, example.label, endpoint.rack, endpoint.port]
		if not str(endpoint.get("cableId", "")).is_empty(): label.text += "\n" + str(endpoint.cableId)
		label.billboard = BaseMaterial3D.BILLBOARD_ENABLED
		label.no_depth_test = true
		label.font_size = 32
		label.outline_size = 9
		label.pixel_size = .009
		label.modulate = Color(cable_colors[role].color) if cable_colors.has(role) else Color.WHITE
		imported.add_child(label)
		label.position = Vector3(float(p.x), float(p.z), -float(p.y))
		_cable_end_tags.append(label)

func _add_cable_highlight_control(parent: VBoxContainer) -> void:
	if _cable_role_meshes.is_empty(): return
	_prepare_cable_purpose_colors()
	if not _cable_color_overrides.is_empty():
		var coloring := OptionButton.new()
		coloring.add_item("Cable colors · by purpose")
		coloring.add_item("Cable colors · by jacket")
		coloring.select(0)
		coloring.item_selected.connect(func(index: int): _set_cable_purpose_colors(index == 0))
		_set_cable_purpose_colors(true)
		parent.add_child(coloring)
	if _cable_highlights.is_empty(): return
	var roles: Array[String] = [""]
	var picker := OptionButton.new()
	picker.add_item("Highlight cable purpose · all")
	for role: String in _cable_highlights:
		if not _cable_role_meshes.has(role): continue
		picker.add_item(str(_cable_highlights[role].label))
		roles.append(role)
	picker.select(0)
	picker.disabled = not _capture_path.is_empty()
	picker.item_selected.connect(func(index: int): _set_cable_highlight(roles[index]))
	parent.add_child(picker)

func _locate_infrastructure(item:Dictionary)->void:
	if is_instance_valid(_infrastructure_outline):
		_infrastructure_outline.queue_free();_infrastructure_outline=null
	if item.is_empty():return
	var lo:Dictionary=item.envelope.min;var hi:Dictionary=item.envelope.max
	var low:=Vector3(float(lo.x),float(lo.z),-float(hi.y));var high:=Vector3(float(hi.x),float(hi.z),-float(lo.y))
	var corners:Array[Vector3]=[]
	for x:int in 2:
		for y:int in 2:
			for z:int in 2:corners.append(Vector3(high.x if x else low.x,high.y if y else low.y,high.z if z else low.z))
	var mesh:=ImmediateMesh.new();var material:=StandardMaterial3D.new();material.shading_mode=BaseMaterial3D.SHADING_MODE_UNSHADED
	material.albedo_color=Color("ffbc70") if item.meta.get("status")=="obstructed" else Color("64ded8");material.no_depth_test=true
	mesh.surface_begin(Mesh.PRIMITIVE_LINES,material)
	for i:int in 8:
		for bit:int in [1,2,4]:
			if (i&bit)==0:mesh.surface_add_vertex(corners[i]);mesh.surface_add_vertex(corners[i|bit])
	mesh.surface_end();_infrastructure_outline=MeshInstance3D.new();_infrastructure_outline.mesh=mesh;_infrastructure_outline.cast_shadow=GeometryInstance3D.SHADOW_CASTING_SETTING_OFF;add_child(_infrastructure_outline)
	_frame_infrastructure_bounds(AABB(low,high-low),item.kind in ["pipe","tray","busway","drop","fitting"])

func _frame_infrastructure_bounds(bounds: AABB, overhead: bool, preferred := Vector3.ZERO) -> void:
	var center:Vector3=bounds.get_center();var direction:Vector3=(camera.global_position-center).normalized()
	if preferred != Vector3.ZERO: direction = preferred.normalized()
	if direction.length_squared()<.1:direction=Vector3(1,.6,1).normalized()
	# Inspect overhead services from above the cabinet instead of behind its front fascia.
	if overhead and center.y>1.5:
		direction.y=maxf(.55,absf(direction.y));direction=direction.normalized()
	if _navigation:_navigation.set_walk(false)
	var distance:float=maxf(1.2,bounds.size.length()*.5/sin(deg_to_rad(25.0))*1.15)
	_apply_camera({"position":[center.x+direction.x*distance,center.y+direction.y*distance,center.z+direction.z*distance],"target":[center.x,center.y,center.z],"up":[0,1,0],"verticalFovDeg":50,"nearM":.02,"farM":3000})

func _build_ui() -> void:
	ui = CanvasLayer.new(); add_child(ui)
	var panel := PanelContainer.new(); panel.position = Vector2(14, 14); ui.add_child(panel)
	var scroll := ScrollContainer.new(); scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED; panel.add_child(scroll)
	var resize_panel := func():
		scroll.custom_minimum_size = Vector2(minf(360, get_viewport().get_visible_rect().size.x-28), maxf(100,minf(650,get_viewport().get_visible_rect().size.y-28)))
		panel.size = Vector2.ZERO
	resize_panel.call(); get_viewport().size_changed.connect(resize_panel)
	var box := VBoxContainer.new(); box.size_flags_horizontal = Control.SIZE_EXPAND_FILL; scroll.add_child(box)
	var title := Label.new(); title.text = "AIDC · Godot native scene review"; box.add_child(title)
	if _capture_path.is_empty():
		Infrastructure.add_cooling_controls(box, manifest.get("infrastructure", {}), _show_rack_cooling, _frame_rack_cooling)
		_add_tray_preview_control(box)
	Infrastructure.add_controls(box,manifest.get("infrastructure",{}),_locate_infrastructure if _capture_path.is_empty() else Callable())
	if not _port_speed_issues.is_empty():
		var port_warning := Label.new(); port_warning.text = "%d links exceed their declared port speed.\nCheck the network design." % _port_speed_issues.size()
		port_warning.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART; port_warning.add_theme_color_override("font_color",Color("ffbc70")); box.add_child(port_warning)
	if not _unresolved_local_collectors.is_empty():
		var collector_warning := Label.new(); collector_warning.text = "%d local cable ends remain unverified.\nCheck the breakout configuration." % _unresolved_local_collectors.size()
		var endpoints := PackedStringArray()
		for index: int in mini(_unresolved_local_collectors.size(), 12):
			var issue: Dictionary = _unresolved_local_collectors[index]
			endpoints.append("%s · %s" % [issue.rackId, issue.port])
		if _unresolved_local_collectors.size() > 12:
			endpoints.append("… %d more" % (_unresolved_local_collectors.size() - 12))
		collector_warning.tooltip_text = "\n".join(endpoints)
		collector_warning.mouse_filter = Control.MOUSE_FILTER_PASS
		collector_warning.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART; collector_warning.add_theme_color_override("font_color",Color("ffbc70")); box.add_child(collector_warning)
	if int(_tray_routing.get("fallbackPaths",0))>0:
		var tray_warning:=Label.new();tray_warning.text="%d overhead routes use schematic paths.\nCheck the tray coverage."%int(_tray_routing.fallbackPaths)
		tray_warning.autowrap_mode=TextServer.AUTOWRAP_WORD_SMART;tray_warning.add_theme_color_override("font_color",Color("ffbc70"));box.add_child(tray_warning)
	if manifest.review.get("referenceServer") is Dictionary:
		var reference: Dictionary = manifest.review.referenceServer
		var source := Label.new(); source.text = "%s · %d%s node · %.1f mm\n%d nodes per rack · %d GPUs per node\nCatalog planning preset" % [str(reference.cooling).capitalize(), int(reference.units), str(reference.unit), float(reference.nodeHeightM) * 1000.0, int(reference.nodesPerRack), int(reference.gpusPerNode)]; box.add_child(source)
	if manifest.review.get("representation") == "project-hall":
		var source := Label.new(); source.text = "%s · %s\nRevision %s" % [manifest.review.project.id, manifest.review.project.hallName, manifest.review.project.revision]; box.add_child(source)
	var options := OptionButton.new(); options.add_item("Normal"); options.add_item("High")
	_quality_options = options
	options.select(1 if profile == "high" else 0)
	options.item_selected.connect(func(index: int): _set_profile("high" if index == 1 else "normal"))
	box.add_child(options)
	_light_model_options = OptionButton.new()
	for label: String in ["Lighting · automatic", "Lighting · fast spots", "Lighting · area fixtures"]: _light_model_options.add_item(label)
	_light_model_options.select(LIGHT_MODELS.find(_light_model_requested))
	_light_model_options.disabled = not _capture_path.is_empty()
	_light_model_options.set_item_disabled(2, RenderingServer.get_current_rendering_method() != "forward_plus" or not ClassDB.class_exists("AreaLight3D"))
	_light_model_options.tooltip_text = "Automatic uses spots in Normal and area fixtures in High.\nSpots reduce GPU cost; area fixtures give broader source-shaped highlights.\nGI, reflections, geometry and 3D resolution keep their own settings.\nArea fixtures require Forward+. An unavailable requested mode falls back to spots."
	_light_model_options.item_selected.connect(func(index: int): _request_light_model(LIGHT_MODELS[index]))
	box.add_child(_light_model_options)
	if not _equipment_finish.indicators.is_empty():
		_rack_led_control = CheckButton.new()
		_rack_led_control.text = "Equipment indicators"
		_rack_led_control.button_pressed = _rack_leds
		_rack_led_control.tooltip_text = "Toggle equipment status LEDs and CDU control screens."
		_rack_led_control.toggled.connect(func(on: bool) -> void: _set_equipment_finish(_demo_finish, on))
		box.add_child(_rack_led_control)
	if _equipment_finish.has_interior_lights():
		_rack_interior_control = CheckButton.new()
		_rack_interior_control.text = "Rack interior lights"
		_rack_interior_control.button_pressed = _rack_interior_lights
		_rack_interior_control.tooltip_text = "Light nearby server and switch faces with hidden lights."
		_rack_interior_control.toggled.connect(func(on: bool) -> void:
			_rack_interior_lights = on
			_equipment_finish.set_interior_lights(on, camera.global_position))
		box.add_child(_rack_interior_control)
	if not _equipment_finish.paint.is_empty():
		_demo_finish_control = CheckButton.new()
		_demo_finish_control.text = "Demo equipment finish"
		_demo_finish_control.button_pressed = _demo_finish
		_demo_finish_control.tooltip_text = "Use charcoal cabinets and a satin steel chassis palette in this view."
		_demo_finish_control.toggled.connect(func(on: bool) -> void: _set_equipment_finish(on, _rack_leds))
		box.add_child(_demo_finish_control)
	_add_render_effect_control(box, "Screen-space reflections", "ssr")
	_add_render_effect_control(box, "Screen-space indirect light", "ssil")
	_appearance.add_controls(box,_request_room_appearance)
	_tone_options = OptionButton.new()
	for name_: String in ["Tone · automatic", "Tone · AgX", "Tone · ACES"]: _tone_options.add_item(name_)
	_tone_options.select(["auto","agx","aces"].find(_tone_map)); _tone_options.disabled = not _capture_path.is_empty()
	_tone_options.item_selected.connect(func(index: int):
		_tone_map = ["auto","agx","aces"][index]; _apply_display())
	box.add_child(_tone_options)
	var exposure_row := HBoxContainer.new(); box.add_child(exposure_row)
	var exposure_label := Label.new(); exposure_label.text = "Exposure · EV"; exposure_row.add_child(exposure_label)
	_exposure_control = SpinBox.new(); _exposure_control.min_value = -2; _exposure_control.max_value = 2; _exposure_control.step = .25
	_exposure_control.value = _exposure_ev; _exposure_control.editable = _capture_path.is_empty(); exposure_row.add_child(_exposure_control)
	_exposure_control.value_changed.connect(func(value: float): _exposure_ev = value; _apply_display())
	var camera_effects := CheckButton.new(); camera_effects.text = "Camera effects"; box.add_child(camera_effects)
	var effects_box := VBoxContainer.new(); effects_box.visible = false; box.add_child(effects_box)
	camera_effects.toggled.connect(func(value: bool): effects_box.visible = value)
	_focus_options = OptionButton.new()
	for name_: String in ["Depth of field · off","Depth of field · view target","Depth of field · manual"]: _focus_options.add_item(name_)
	_focus_options.select(["off","target","manual"].find(_focus_mode)); _focus_options.disabled = not _capture_path.is_empty()
	_focus_options.item_selected.connect(func(index: int): _focus_mode = ["off","target","manual"][index]; _apply_focus())
	effects_box.add_child(_focus_options)
	var focus_row := HBoxContainer.new(); effects_box.add_child(focus_row)
	var focus_label := Label.new(); focus_label.text = "Focus distance · m"; focus_row.add_child(focus_label)
	_focus_distance_control = SpinBox.new(); _focus_distance_control.min_value = .2; _focus_distance_control.max_value = 50; _focus_distance_control.step = .1; _focus_distance_control.value = _focus_distance
	_focus_distance_control.editable = _capture_path.is_empty() and _focus_mode == "manual"; focus_row.add_child(_focus_distance_control)
	_focus_distance_control.value_changed.connect(func(value: float): _focus_distance = value; _apply_focus())
	var blur_label := Label.new(); blur_label.text = "Background blur"; effects_box.add_child(blur_label)
	_focus_strength_control = HSlider.new(); _focus_strength_control.min_value = .01; _focus_strength_control.max_value = .06; _focus_strength_control.step = .005; _focus_strength_control.value = _focus_strength
	_focus_strength_control.editable = _capture_path.is_empty(); effects_box.add_child(_focus_strength_control)
	_focus_strength_control.value_changed.connect(func(value: float): _focus_strength = value; _apply_focus())
	var sound := CheckButton.new(); sound.text = "Room ambience"; box.add_child(sound)
	var sound_box := VBoxContainer.new(); sound_box.visible = false; box.add_child(sound_box)
	sound.toggled.connect(func(value: bool): sound_box.visible = value)
	_ambience_options = OptionButton.new()
	for name_: String in ["Sound · off","Sound · server fans","Sound · cooling plant"]: _ambience_options.add_item(name_)
	_ambience_options.select(["off","fans","cooling"].find(_ambience_mode)); _ambience_options.disabled = not _capture_path.is_empty()
	_ambience_options.item_selected.connect(func(index: int):
		_ambience_mode = ["off","fans","cooling"][index]; _ambience.set_mode(_ambience_mode))
	sound_box.add_child(_ambience_options)
	var volume_label := Label.new(); volume_label.text = "Volume"; sound_box.add_child(volume_label)
	_ambience_volume_control = HSlider.new(); _ambience_volume_control.min_value = 0; _ambience_volume_control.max_value = 100; _ambience_volume_control.step = 1; _ambience_volume_control.value = _ambience_volume
	_ambience_volume_control.editable = _capture_path.is_empty(); sound_box.add_child(_ambience_volume_control)
	_ambience_volume_control.value_changed.connect(func(value: float): _ambience_volume = value; _ambience.set_volume(value))
	var sound_note := Label.new(); sound_note.text = "Illustrative room sound · pauses in background"; sound_note.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART; sound_box.add_child(sound_note)
	_lod_options = OptionButton.new()
	_lod_options.add_item("Geometry detail · adaptive"); _lod_options.add_item("Geometry detail · full")
	_lod_options.select(1 if _mesh_lod_mode == "full" else 0)
	_lod_options.disabled = not _capture_path.is_empty()
	_lod_options.item_selected.connect(func(index: int): _apply_mesh_lod("full" if index == 1 else "adaptive"))
	box.add_child(_lod_options)
	_reflection_options = OptionButton.new()
	_reflection_options.add_item("Reflections · local aisles"); _reflection_options.add_item("Reflections · hall only")
	_reflection_options.select(1 if _reflection_mode == "hall" else 0)
	_reflection_options.disabled = not _capture_path.is_empty()
	_reflection_options.item_selected.connect(func(index: int):
		_reflection_mode = "hall" if index == 1 else "local"
		_reflections.set_mode(_reflection_mode))
	box.add_child(_reflection_options)
	var gi := OptionButton.new(); _gi_options = gi
	var gi_names: Array[String] = ["auto", "ambient", "sdfgi", "voxel"]
	for label: String in ["GI · automatic", "GI · ambient + probe", "GI · dynamic SDFGI", "GI · baked VoxelGI"]: gi.add_item(label)
	gi.select(gi_names.find(_gi_requested))
	gi.item_selected.connect(func(index: int):
		_gi_requested = gi_names[index]
		_set_profile(profile))
	box.add_child(gi)
	_scale_options = OptionButton.new()
	var scales: Array[float] = [0.5,0.75,1.0,1.25]
	for scale_: float in scales: _scale_options.add_item("3D resolution · %d%%" % roundi(scale_*100))
	_scale_options.select(scales.find(_render_scale))
	_scale_options.disabled = not _capture_path.is_empty()
	_scale_options.item_selected.connect(func(index: int): _apply_render_scale(scales[index]))
	box.add_child(_scale_options)
	_aa_options = OptionButton.new()
	for label: String in ["Anti-aliasing · automatic","Anti-aliasing · off","Anti-aliasing · MSAA 2×","Anti-aliasing · MSAA 4×","Anti-aliasing · TAA","Anti-aliasing · FSR2"]: _aa_options.add_item(label)
	_aa_options.select(Antialiasing.MODES.find(_aa_mode)); _aa_options.disabled = not _capture_path.is_empty()
	_aa_options.item_selected.connect(func(index: int): _aa_mode = Antialiasing.MODES[index]; _apply_antialiasing())
	box.add_child(_aa_options)
	var views := OptionButton.new()
	_view_options = views
	views.disabled = not _capture_path.is_empty()
	var names: Array = manifest.review.views.keys()
	for view: String in names: views.add_item(view.capitalize())
	views.select(maxi(0, names.find(_view_requested if not _view_requested.is_empty() else manifest.review.view)))
	views.item_selected.connect(func(index: int):
		var pose: Dictionary = _initial_camera.duplicate(true)
		pose.merge(manifest.review.views[names[index]], true)
		_apply_camera(pose))
	box.add_child(views)
	_walk_button = CheckButton.new(); _walk_button.text = "Walk at 1.7 m"
	_walk_button.disabled = not _navigation.reason.is_empty() or not _navigation.enabled
	_walk_button.toggled.connect(func(value: bool):
		if not _navigation.set_walk(value): _walk_button.set_pressed_no_signal(false)
		_walk_button.release_focus())
	_navigation.mode_changed.connect(func(value: bool): _walk_button.set_pressed_no_signal(value))
	box.add_child(_walk_button)
	var help := Label.new()
	help.text = "Walk: WASD · RMB look · Shift faster · Esc exit\nInspect: LMB orbit · RMB pan · wheel zoom" if _navigation.reason.is_empty() else _navigation.reason
	help.add_theme_font_size_override("font_size", 12); box.add_child(help)
	status_label = Label.new(); box.add_child(status_label)
	var reset := Button.new(); reset.text = "Restore exported camera"; reset.disabled = not _capture_path.is_empty(); reset.pressed.connect(func(): _apply_camera(_initial_camera)); box.add_child(reset)
	if _flow:
		_flow_label = Label.new(); box.add_child(_flow_label)
		_flow_pause = CheckButton.new(); _flow_pause.text = "Pause solved-field tracers"; box.add_child(_flow_pause)
		_flow_pause.disabled = not _capture_path.is_empty()
		_flow_pause.toggled.connect(func(value: bool): _flow.paused = value or _bridge_stale)
		_flow_speed = OptionButton.new(); box.add_child(_flow_speed)
		var speeds: Array[float] = [.25,.5,1.0,2.0,4.0]
		for value: float in speeds: _flow_speed.add_item("Tracer speed · %.2f×" % value)
		_flow_speed.select(2); _flow_speed.disabled = not _capture_path.is_empty()
		_flow_speed.item_selected.connect(func(index: int): _flow.speed = speeds[index])
		_flow_density = OptionButton.new(); box.add_child(_flow_density)
		var counts: Array[int] = [1000,4000,10000,20000]
		for value: int in counts: _flow_density.add_item("Tracers · %d" % value)
		_flow_density.select(maxi(0,counts.find(_flow_count))); _flow_density.disabled = not _capture_path.is_empty()
		_flow_density.item_selected.connect(func(index: int): _flow.set_density(counts[index]))
		_section_options = OptionButton.new(); box.add_child(_section_options)
		for label: String in ["Temperature section · hidden","Temperature section · horizontal XY","Temperature section · vertical XZ","Temperature section · vertical YZ"]: _section_options.add_item(label)
		_section_options.disabled = not _capture_path.is_empty()
		_section_options.item_selected.connect(func(index: int): _temperature.set_mode(["hidden","z","y","x"][index]); _sync_temperature_ui())
		_section_position = SpinBox.new(); _section_position.step = .05; _section_position.suffix = " m"; box.add_child(_section_position)
		_section_position.value_changed.connect(func(value: float):
			if not _section_sync: _temperature.set_coordinate(value); _sync_temperature_ui())
		_section_opacity = HSlider.new(); _section_opacity.min_value = .15; _section_opacity.max_value = .8; _section_opacity.step = .05; _section_opacity.value = .45; box.add_child(_section_opacity)
		_section_opacity.value_changed.connect(func(value: float): _temperature.set_opacity(value); _sync_temperature_ui())
		_section_label = Label.new(); box.add_child(_section_label); _sync_temperature_ui()
	if not cable_colors.is_empty():
		var legend := Label.new(); legend.text = "Cable purpose colors"; box.add_child(legend)
		for role: String in cable_colors:
			var row := HBoxContainer.new(); box.add_child(row)
			# The swatch is the unlit color used in purpose view.
			var swatch := ColorRect.new(); swatch.color = Color(cable_colors[role].color); swatch.custom_minimum_size = Vector2(18, 12); row.add_child(swatch)
			var label := Label.new(); label.text = cable_colors[role].meaning if not cable_colors[role].meaning.is_empty() else str(_cable_highlights.get(role, {}).get("label", role.capitalize())); row.add_child(label)
	_add_cable_highlight_control(box)
	for label: Node in box.find_children("*", "Label", true, false):
		label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART; label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	if _capture_path.is_empty():
		_rack_inspection = RackInspection.new()
		ui.add_child(_rack_inspection)
		_rack_inspection.configure(imported)

func _sync_temperature_ui() -> void:
	if not _temperature or not _section_position: return
	_section_sync = true
	var axis: int = _temperature.axis
	_section_position.min_value = _temperature.bounds.position[axis]
	_section_position.max_value = _temperature.bounds.end[axis]-.000001
	_section_position.set_value_no_signal(_temperature.positions[axis])
	_section_options.disabled = _bridge_stale or not _capture_path.is_empty()
	_section_position.editable = _temperature.mode != "hidden" and not _bridge_stale and _capture_path.is_empty()
	_section_opacity.editable = _section_position.editable
	_section_sync = false
	_section_label.text = "Solved temperature · 20°C blue → 45°C red"
	if _temperature.mode != "hidden":
		_section_label.text += "\n%s = %.2f m · cell centre %.2f m\n%.2f m grid · %.0f%% opacity" % ["Height above FFL" if axis == 2 else ("Hall X" if axis == 0 else "Hall Y"),_temperature.positions[axis],float(_temperature.record.cell_center_m),_temperature.field.cs,_temperature.opacity*100]
	_section_label.text += "\nCell values; no interpolation."
	if _bridge_stale: _section_label.text += "\nSTALE — section hidden"

func _process(_delta: float) -> void:
	_bridge_poll(_delta)
	if camera: _equipment_finish.update_interior_lights(_delta, camera.global_position)
	if _rack_inspection and camera:
		_rack_inspection.update_hover(_delta, camera, ui.visible and not _gi_preparing and not _bridge_stale and get_window().has_focus())
	if not camera or _capturing or _gi_preparing: return
	if _capture_path.is_empty(): _equipment_finish.update_status_leds(_delta)
	if _focus:
		_focus.tick(_navigation.target,_navigation.walking); features.focus = _focus.summary()
	if _ambience: features.ambience = _ambience.summary()
	_reflections.tick(_delta)
	features.reflections = _reflections.summary()
	if _reflections.busy():
		if status_label: status_label.text = "Preparing local reflections · %d active / %d pending" % [int(features.reflections.active),int(features.reflections.pending)]
		_ready_usec = Time.get_ticks_usec(); _previous_usec = _ready_usec
		_warmup_frames = 0; _sample_started_usec = 0
		_wall_ms.clear(); _gpu_ms.clear(); _cpu_ms.clear()
		return
	var now: int = Time.get_ticks_usec()
	var wall: float = float(now - _previous_usec) / 1000.0; _previous_usec = now
	_warmup_frames += 1
	if now - _ready_usec > 4_000_000 and _warmup_frames > 120:
		if _bridge_ready_pending:
			_bridge_ready_pending = false
			_bridge_ready()
		if _sample_started_usec == 0:
			_sample_started_usec = now
			_warmup_elapsed_ms = float(now - _ready_usec) / 1000.0
		_wall_ms.append(wall)
		var viewport: RID = get_viewport().get_viewport_rid()
		_gpu_ms.append(RenderingServer.viewport_get_measured_render_time_gpu(viewport))
		_cpu_ms.append(RenderingServer.viewport_get_measured_render_time_cpu(viewport))
		if _capture_path.is_empty() and _wall_ms.size() > 240:
			_wall_ms.pop_front(); _gpu_ms.pop_front(); _cpu_ms.pop_front()
	if status_label:
		status_label.text = "%s · %s\n%.0f FPS · GI %s · SSR %s\n%d area / %d spot lights · %d%% 3D%s" % [RenderingServer.get_video_adapter_name(), features.renderer, Engine.get_frames_per_second(), str(features.gi_effective), str(features.ssr), int(features.area_lights), int(features.spot_lights),roundi(_render_scale*100), "\nCapability fallback" if features.fallback else ""]
		if _bridge_stale: status_label.text += "\nProject changed: update this view in AIDC Studio."
		status_label.text += "\nReflections · %s · %d / %d local" % [features.reflections.effective,int(features.reflections.active),int(features.reflections.budget)]
		status_label.text += "\nTone · %s · %+.2f EV%s" % [features.tone_mapper,_exposure_ev," (fallback)" if _display_record.fallback else ""]
		status_label.text += "\nAA · %s%s" % [str(_aa_record.get("effective","off")).to_upper()," · "+str(_aa_record.reason) if _aa_record.get("fallback",false) else ""]
		if _focus_mode != "off": status_label.text += "\nDepth of field · %s · %.2f m%s" % [features.focus.effective,float(features.focus.focus_distance_m)," (Forward+ required)" if features.focus.fallback else ""]
		if _ambience_mode != "off": status_label.text += "\nAmbience · %s · %.0f%%%s" % [_ambience_mode,_ambience_volume," (background paused)" if features.ambience.paused_for_focus else ""]
	if _flow_label and _flow:
		var info: Dictionary = _flow.summary()
		var timing_scope: String = "CPU enqueue" if _flow is GPUFlow else "CPU update"
		_flow_label.text = "Solved CFD · %s · %s\n%s · input %s\n%d tracers · %.2f s · %.2f ms %s\n20°C blue → 45°C red\nMassless steady-field tracers; not dust physics.%s" % [info.case,"converged" if info.converged else "NOT converged",info.solver_version,str(info.input_sha256).left(12),info.count,info.elapsed_seconds,info.last_update_cpu_ms,timing_scope,"\nSTALE — particles hidden" if _bridge_stale else ""]
		if info.stationary: _flow_label.text += "\nNo moving fluid cells; no synthetic motion."
		_flow_label.text += "\n"+str(info.execution)
		var grid: Dictionary = info.grid
		_flow_label.text += "\nGrid z %.2f–%.2f m; underfloor flow excluded." % [float(grid.origin.z),float(grid.origin.z)+float(grid.nz)*float(grid.cellSize)]
		if not _flow_fallback.is_empty(): _flow_label.text += "\nFallback: "+_flow_fallback
	if not _capture_path.is_empty() and _wall_ms.size() >= 120 and now - _sample_started_usec >= 3_000_000:
		_capturing = true
		_capture()

func _capture() -> void:
	ui.hide()
	await RenderingServer.frame_post_draw
	await RenderingServer.frame_post_draw
	var image: Image = get_viewport().get_texture().get_image()
	DirAccess.make_dir_recursive_absolute(_capture_path.get_base_dir())
	if image.is_empty() or image.save_png(_capture_path) != OK:
		_failure("Failed to save actual renderer image"); return
	var sorted: Array[float] = _wall_ms.duplicate(); sorted.sort()
	var total: float = 0.0
	for value in _wall_ms: total += value
	var gpu_total: float = 0.0
	for value in _gpu_ms: gpu_total += value
	var cpu_total: float = 0.0
	for value in _cpu_ms: cpu_total += value
	var luminance_min: float = 1.0
	var luminance_max: float = 0.0
	var luminance_sum: float = 0.0
	for y in range(36):
		for x in range(64):
			var pixel: Color = image.get_pixel(int(x * image.get_width() / 64), int(y * image.get_height() / 36))
			var luminance: float = pixel.r * 0.2126 + pixel.g * 0.7152 + pixel.b * 0.0722
			luminance_min = minf(luminance_min, luminance); luminance_max = maxf(luminance_max, luminance); luminance_sum += luminance
	var report := {
		"schema": "aidc.godot-render/1", "rendered": true, "engine": Engine.get_version_info(),
		"viewpoint": _view_requested if not _view_requested.is_empty() else manifest.review.view,
		"adapter": RenderingServer.get_video_adapter_name(), "api": RenderingServer.get_video_adapter_api_version(),
		"display_driver": DisplayServer.get_name(), "source_sha256": manifest.scene.sha256,
		"field": _flow.summary() if _flow else {},
		"temperature_section": _temperature.summary() if _temperature else {},
		"project": manifest.review.get("project"),
		"reference_server": manifest.review.get("referenceServer"),
		"lighting": manifest.lighting, "room": manifest.room,
		"features": features, "statistics": statistics, "output": _capture_path,
		"gi_cache": _gi_record if features.voxelgi else {}, "resolved_lights": _resolved_lights,
		"light_gain": _light_gain,
		"room_appearance":_appearance.summary(),
		"navigation": {"mode": "walk" if _navigation.walking else "inspection", "eye_height_m": _navigation.EYE_HEIGHT, "declared_envelopes": _navigation.envelope_count, "unavailable_reason": _navigation.reason},
		"cable_color_codes": cable_colors,
		"cable_materials": cable_materials,
		"width": image.get_width(), "height": image.get_height(), "camera": _camera_record(),
		"resolution": {"render_scale": _render_scale,"filter":_aa_record.get("upscaler","bilinear"),"internal_pixels_estimate":[floori(image.get_width()*_render_scale),floori(image.get_height()*_render_scale)]},
		"timing": {"samples": _wall_ms.size(), "warmup_min_seconds": 4, "warmup_min_frames": 120, "warmup_actual_ms": _warmup_elapsed_ms, "sample_elapsed_ms": float(Time.get_ticks_usec() - _sample_started_usec) / 1000.0, "frame_mean_ms": total / _wall_ms.size(), "frame_p50_ms": sorted[int(sorted.size() * 0.5)], "frame_p95_ms": sorted[int(sorted.size() * 0.95)], "frame_max_ms": sorted.back(), "gpu_mean_ms": gpu_total / _gpu_ms.size(), "render_cpu_mean_ms": cpu_total / _cpu_ms.size()},
		"draw_calls": Performance.get_monitor(Performance.RENDER_TOTAL_DRAW_CALLS_IN_FRAME),
		"image_luminance": {"min": luminance_min, "max": luminance_max, "mean": luminance_sum / (64 * 36)},
		"primitives": Performance.get_monitor(Performance.RENDER_TOTAL_PRIMITIVES_IN_FRAME),
		"reference_equivalence": "not-established"
	}
	_write_json(_capture_path.get_basename() + ".render.json", report)
	print(JSON.stringify(report))
	# Let resources retire before shutting down the rendering device.
	image = null
	imported.queue_free(); world.queue_free()
	if _voxel: _voxel.queue_free()
	for probe: Node in find_children("*", "ReflectionProbe", true, false): probe.queue_free()
	get_viewport().use_taa = false
	await get_tree().process_frame
	await RenderingServer.frame_post_draw
	get_tree().quit(0)

func _camera_record() -> Dictionary:
	return {"position": [camera.position.x, camera.position.y, camera.position.z], "forward": [-camera.global_basis.z.x, -camera.global_basis.z.y, -camera.global_basis.z.z], "up": [camera.global_basis.y.x, camera.global_basis.y.y, camera.global_basis.y.z], "vertical_fov_deg": camera.fov, "near_m": camera.near, "far_m": camera.far}

func _write_json(path: String, value: Dictionary) -> void:
	var file: FileAccess = FileAccess.open(path, FileAccess.WRITE)
	if file: file.store_string(JSON.stringify(value, "\t"))

func _failure(message: String) -> void:
	push_error("AIDC: " + message)
	_bridge_state("error", {"rendered": false, "error": message})
	if not _capture_path.is_empty():
		DirAccess.make_dir_recursive_absolute(_capture_path.get_base_dir())
		_write_json(_capture_path.get_basename() + ".failure.json", {"rendered": false, "error": message})
	get_tree().quit(2)
