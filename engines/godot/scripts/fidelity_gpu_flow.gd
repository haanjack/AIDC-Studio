extends "res://scripts/fidelity_flow.gd"
## GPU-resident integration and draw. CPU readback is explicit diagnostics only.
const Kernel = preload("res://scripts/fidelity_gpu_kernel.gd")
var gpu_ready: bool = false
var gpu_error: String = ""
var _kernel: RefCounted
var _head_texture: Texture2DRD
var _previous_texture: Texture2DRD
var _draw_material: ShaderMaterial
var _submissions: int = 0
var _readbacks: int = 0
var _shader_sha: String = ""
var _snapshot_pending: bool = false
var _snapshot_result: Dictionary = {}
var _last_snapshot: Dictionary = {}
var _closing: bool = false

func configure(candidate: Field, density: int = 4000) -> Dictionary:
	var prepared: Dictionary = _prepare_field(candidate)
	if not prepared.ok: return prepared
	count = 0 if seeds.is_empty() else clampi(density,0,Kernel.CAPACITY)
	_kernel = Kernel.new()
	_kernel.initialized.connect(_on_initialized,CONNECT_DEFERRED)
	_kernel.snapshot_ready.connect(_on_snapshot,CONNECT_DEFERRED)
	var configuration: Dictionary = Kernel.configuration(field,seeds)
	var retained: RefCounted = _kernel
	RenderingServer.call_on_render_thread(func(): retained.initialize(configuration))
	return {"ok":true,"pending":true,"count":count}

func _on_initialized(result: Dictionary) -> void:
	if _closing: return
	if not result.ok: gpu_error = str(result.error); return
	_shader_sha = str(result.shader_sha256)
	_head_texture = Texture2DRD.new(); _head_texture.texture_rd_rid = result.head
	_previous_texture = Texture2DRD.new(); _previous_texture.texture_rd_rid = result.previous
	_draw_material = ShaderMaterial.new(); _draw_material.shader = load("res://shaders/fidelity_flow_draw.gdshader")
	_draw_material.set_shader_parameter("head_state",_head_texture)
	_draw_material.set_shader_parameter("previous_state",_previous_texture)
	_draw_material.set_shader_parameter("state_width",Kernel.WIDTH)
	_draw_material.set_shader_parameter("temperature_range",temperature_range)
	var vertices := PackedVector3Array(); var uv := PackedVector2Array(); var indices := PackedInt32Array()
	for part: int in 2:
		for point: Vector2 in [Vector2(0,0),Vector2(1,0),Vector2(0,1),Vector2(1,1)]:
			vertices.append(Vector3(point.x-.5,point.y-.5,0)); uv.append(point+Vector2(part*2,0))
		for index: int in [0,1,2,2,1,3]: indices.append(part*4+index)
	var arrays: Array = []; arrays.resize(Mesh.ARRAY_MAX)
	arrays[Mesh.ARRAY_VERTEX] = vertices; arrays[Mesh.ARRAY_TEX_UV] = uv; arrays[Mesh.ARRAY_INDEX] = indices
	var mesh := ArrayMesh.new(); mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES,arrays); mesh.surface_set_material(0,_draw_material)
	var multi := MultiMesh.new(); multi.transform_format = MultiMesh.TRANSFORM_3D; multi.mesh = mesh; multi.instance_count = Kernel.CAPACITY
	var transforms := PackedFloat32Array(); transforms.resize(Kernel.CAPACITY*12)
	for i: int in Kernel.CAPACITY: transforms[i*12] = 1; transforms[i*12+5] = 1; transforms[i*12+10] = 1
	multi.buffer = transforms
	var size_: Vector3 = Vector3(field.dims.x,field.dims.z,field.dims.y)*field.cs
	multi.custom_aabb = AABB(Vector3(field.origin.x,field.origin.z,-field.origin.y-size_.z),size_).grow(.05)
	_heads = MultiMeshInstance3D.new(); _heads.name = "GPU resident CFD heads and paths"; _heads.multimesh = multi
	_heads.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(_heads)
	gpu_ready = true
	set_density(count)

func set_density(density: int) -> void:
	count = 0 if seeds.is_empty() else clampi(density,0,Kernel.CAPACITY)
	if not gpu_ready: return
	_heads.multimesh.visible_instance_count = count
	var retained: RefCounted = _kernel; var amount: int = count
	RenderingServer.call_on_render_thread(func(): retained.dispatch(amount,0.0,1))
	_submissions += 1
	_last_snapshot.clear()

func step(seconds: float) -> void:
	if not gpu_ready or paused or seconds <= 0 or not is_finite(seconds) or _closing: return
	var began: int = Time.get_ticks_usec()
	elapsed += seconds
	var retained: RefCounted = _kernel; var amount: int = count
	RenderingServer.call_on_render_thread(func(): retained.dispatch(amount,seconds,0))
	_submissions += 1; update_ms = float(Time.get_ticks_usec()-began)/1000.0

func diagnostic(inputs: bool = false, images: bool = false) -> Dictionary:
	if not gpu_ready or _snapshot_pending or _closing: return {"ok":false,"error":"GPU diagnostics unavailable"}
	_snapshot_pending = true
	_snapshot_result = {}
	var retained: RefCounted = _kernel; var amount: int = count
	RenderingServer.call_on_render_thread(func(): retained.snapshot(amount,inputs,images))
	return await _wait_for_snapshot()

func _wait_for_snapshot() -> Dictionary:
	# Resume on SceneTree's next frame, not inside a signal emitted by this node. A diagnostic
	# consumer may release the viewer immediately after the result is returned.
	while _snapshot_pending and not _closing: await get_tree().process_frame
	return _snapshot_result

## Explicit QA probe: no production caller injects positions or reads them back.
func render_probe(points: PackedVector3Array) -> Dictionary:
	if not gpu_ready or not paused or _snapshot_pending or _closing or points.is_empty() or points.size() > Kernel.CAPACITY: return {"ok":false}
	count = points.size(); _heads.multimesh.visible_instance_count = count
	var bytes := PackedByteArray(); bytes.resize(count*48)
	for i: int in count:
		for axis: int in 3: bytes.encode_float(i*48+axis*4,points[i][axis])
		bytes.encode_float(i*48+12,1.0); bytes.encode_float(i*48+28,8.0)
	_snapshot_pending = true
	_snapshot_result = {}
	var retained: RefCounted = _kernel; var amount: int = count
	RenderingServer.call_on_render_thread(func(): retained.render_probe(bytes,amount))
	return await _wait_for_snapshot()

func _on_snapshot(result: Dictionary) -> void:
	_snapshot_pending = false
	_snapshot_result = result
	if result.get("ok",false):
		_readbacks = int(result.readbacks)
		_last_snapshot = {"readbacks":_readbacks,"dispatches":result.dispatches}

func summary() -> Dictionary:
	var result: Dictionary = super.summary()
	for key: String in ["moved_steps","blocked_steps","budget_steps","respawns"]: result.erase(key)
	result.execution = "GPU compute + resident state textures"
	result.gpu_ready = gpu_ready; result.gpu_shader_sha256 = _shader_sha
	result.gpu_dispatch_submissions = _submissions; result.diagnostic_readbacks = _readbacks
	result.last_update_cpu_ms = update_ms
	result.cpu_time_scope = "render-thread enqueue only; not GPU execution"
	return result

func _exit_tree() -> void:
	_closing = true; gpu_ready = false
	if _draw_material:
		_draw_material.set_shader_parameter("head_state",null); _draw_material.set_shader_parameter("previous_state",null)
	if _head_texture: _head_texture.texture_rd_rid = RID()
	if _previous_texture: _previous_texture.texture_rd_rid = RID()
	if _kernel:
		var retained: RefCounted = _kernel
		RenderingServer.call_on_render_thread(func(): retained.dispose())
		_kernel = null
	_snapshot_result = {"ok":false,"error":"Native flow was closed"}; _snapshot_pending = false
