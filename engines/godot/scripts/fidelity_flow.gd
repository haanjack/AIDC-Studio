extends Node3D
## Persistent batched heads/tails, driven only by the verified solved velocity field.
const Field = preload("res://scripts/fidelity_field.gd")
var field: Field
var positions := PackedVector3Array()
var ages := PackedFloat32Array()
var lifetimes := PackedFloat32Array()
var seeds := PackedInt32Array()
var elapsed: float = 0.0
var speed: float = 1.0
var paused: bool = false
var count: int = 0
var moved_steps: int = 0
var blocked_steps: int = 0
var budget_steps: int = 0
var respawns: int = 0
var update_ms: float = 0.0
var temperature_range := Vector2(20,45)
var _random := RandomNumberGenerator.new()
var _heads: MultiMeshInstance3D
var _tails: MultiMeshInstance3D

func _prepare_field(candidate: Field) -> Dictionary:
	field = candidate
	if field.header.is_empty(): return {"ok": false, "error": "No verified numerical field"}
	seeds.clear()
	_random.seed = 2317
	var stride: int = maxi(1,int(ceil(float(field.solid.size())/300000.0)))
	for cell: int in field.solid.size():
		if field.solid[cell] or cell%stride: continue
		if Vector3(field.velocity[3*cell],field.velocity[3*cell+1],field.velocity[3*cell+2]).length() > .01: seeds.append(cell)
	return {"ok":true}

func configure(candidate: Field, density: int = 4000) -> Dictionary:
	var prepared: Dictionary = _prepare_field(candidate)
	if not prepared.ok: return prepared
	var material := StandardMaterial3D.new()
	material.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	material.vertex_color_use_as_albedo = true
	material.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	material.no_depth_test = false
	var sphere := SphereMesh.new(); sphere.radius = .012; sphere.height = .024; sphere.radial_segments = 6; sphere.rings = 3; sphere.material = material
	var box := BoxMesh.new(); box.size = Vector3(.007,.007,1); box.material = material
	_heads = _batch("CFD tracer heads", sphere); _tails = _batch("CFD tracer safe paths", box)
	set_density(density)
	return {"ok": true, "count": count}

func _batch(title: String, mesh: Mesh) -> MultiMeshInstance3D:
	var node := MultiMeshInstance3D.new(); node.name = title
	var multi := MultiMesh.new(); multi.transform_format = MultiMesh.TRANSFORM_3D; multi.use_colors = true; multi.mesh = mesh
	node.multimesh = multi; node.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(node)
	return node

func set_density(density: int) -> void:
	if not _heads: return
	count = 0 if seeds.is_empty() else clampi(density,0,20000)
	positions.resize(count); ages.resize(count); lifetimes.resize(count)
	_heads.multimesh.instance_count = count; _tails.multimesh.instance_count = count
	for particle: int in count:
		_spawn(particle); ages[particle] = _random.randf()*lifetimes[particle]*.8
		_draw(particle,positions[particle],false)

func _spawn(particle: int) -> void:
	var cell: int = seeds[_random.randi_range(0,seeds.size()-1)]
	var i: int = cell%field.dims.x
	var j: int = int(cell/field.dims.x)%field.dims.y
	var k: int = int(cell/(field.dims.x*field.dims.y))
	positions[particle] = field.origin+Vector3(i+.05+_random.randf()*.9,j+.05+_random.randf()*.9,k+.05+_random.randf()*.9)*field.cs
	ages[particle] = 0; lifetimes[particle] = 3+_random.randf()*5
	respawns += 1

static func world(point: Vector3) -> Vector3:
	return Vector3(point.x,point.z,-point.y)

func _draw(particle: int, previous: Vector3, safe_path: bool) -> void:
	var point: Vector3 = positions[particle]; var cell: int = field.fluid_cell(point)
	var color := Color(0,0,0,0)
	if cell >= 0:
		var fraction: float = clampf((field.temperature[cell]-temperature_range.x)/maxf(.1,temperature_range.y-temperature_range.x),0,1)
		color = Color.from_hsv((1-fraction)*.667,.95,1)
		color.a = minf(.85,minf(ages[particle]*2,(lifetimes[particle]-ages[particle])*1.5))
	_heads.multimesh.set_instance_transform(particle,Transform3D(Basis.IDENTITY,world(point)))
	_heads.multimesh.set_instance_color(particle,color)
	var start: Vector3 = world(previous); var end: Vector3 = world(point); var length_: float = start.distance_to(end)
	var transform_ := Transform3D(Basis().scaled(Vector3.ZERO),end)
	if safe_path and length_ > 1e-7 and field.fluid_segment(previous,point):
		var direction: Vector3 = (end-start).normalized()
		var up := Vector3.RIGHT if absf(direction.dot(Vector3.UP)) > .99 else Vector3.UP
		var orientation: Basis = Basis.looking_at(direction,up)
		orientation.z *= length_
		transform_ = Transform3D(orientation,(start+end)*.5)
	_tails.multimesh.set_instance_transform(particle,transform_)
	color.a *= .6; _tails.multimesh.set_instance_color(particle,color)

func step(seconds: float) -> void:
	if not field or paused or seconds <= 0 or not is_finite(seconds): return
	var began: int = Time.get_ticks_usec(); elapsed += seconds
	for particle: int in count:
		var previous: Vector3 = positions[particle]
		ages[particle] += seconds
		var safe: bool = false
		if ages[particle] <= lifetimes[particle]:
			positions[particle] = field.advect(previous,seconds)
			var result: String = field.step_status
			safe = result in ["moved","stationary"]
			if result == "moved": moved_steps += 1
			elif result == "blocked": blocked_steps += 1
			elif result == "budget": budget_steps += 1
		if not safe: _spawn(particle)
		_draw(particle,previous,safe)
	update_ms = float(Time.get_ticks_usec()-began)/1000.0

func _process(delta: float) -> void:
	step(minf(delta,.05)*speed)

func summary() -> Dictionary:
	if not field: return {}
	return {"provenance":"solver", "field_sha256":field.sha256, "input_sha256":field.header.inputSha256, "solver_version":field.header.solverVersion, "case":field.header.caseKind, "converged":field.header.converged, "grid":field.header.grid, "count":count, "stationary":seeds.is_empty(), "elapsed_seconds":elapsed, "paused":paused, "speed":speed, "moved_steps":moved_steps, "blocked_steps":blocked_steps, "budget_steps":budget_steps, "respawns":respawns, "last_update_cpu_ms":update_ms, "integrator":"RK2-quarter-cell-CFL-solid-and-MAC-faces", "simulation":"massless-steady-field-tracers", "execution":"CPU integration + MultiMesh rendering"}
