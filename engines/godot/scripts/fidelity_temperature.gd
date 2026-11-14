extends Node3D
## Exact cell temperatures from the validated field. One nearest-filtered texel per solver cell.
const Field = preload("res://scripts/fidelity_field.gd")
var field: Field
var mode: String = "hidden"
var axis: int = 2
var positions := Vector3.ZERO
var bounds: AABB
var stale: bool = false
var opacity: float = .45
var cell: int = 0
var record: Dictionary = {}
var texture: ImageTexture
var plane: MeshInstance3D
var material: ShaderMaterial
var _texture_axis: int = -1
var _texture_cell: int = -1
var _texture_digest: String = ""

func configure(candidate: Field) -> void:
	field = candidate
	bounds = AABB(field.origin,Vector3(field.dims)*field.cs)
	var inputs: Dictionary = JSON.parse_string(field.header.inputsJSON)
	var halls: Variant = inputs.project.get("halls",[])
	if halls is Array:
		for hall: Variant in halls:
			if not hall is Dictionary or hall.get("id") != field.header.hallId: continue
			var dimensions := Vector3(float(hall.get("width",0)),float(hall.get("depth",0)),float(hall.get("clearHeight",0)))
			if inputs.options.get("includePlenum",true): dimensions.z += float(hall.get("ceilingPlenumHeight",0))
			if dimensions.is_finite() and dimensions.x > 0 and dimensions.y > 0 and dimensions.z > 0:
				var cropped: AABB = bounds.intersection(AABB(Vector3.ZERO,dimensions))
				if cropped.has_volume(): bounds = cropped
			break
	positions = bounds.get_center(); positions.z = clampf(1.7,bounds.position.z,bounds.end.z-.000001)
	material = ShaderMaterial.new(); material.shader = load("res://shaders/fidelity_temperature.gdshader")
	material.set_shader_parameter("opacity",opacity)
	plane = MeshInstance3D.new(); plane.name = "SolvedGridTemperatureSection"; plane.material_override = material
	plane.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF; plane.gi_mode = GeometryInstance3D.GI_MODE_DISABLED
	add_child(plane); hide()

func set_mode(value: String) -> void:
	if value not in ["hidden","z","y","x"]: return
	mode = value
	if value != "hidden":
		axis = {"x":0,"y":1,"z":2}[value]; _rebuild()
	visible = value != "hidden" and not stale

func set_coordinate(value: float) -> void:
	if not is_finite(value): return
	positions[axis] = clampf(value,bounds.position[axis],bounds.end[axis]-.000001)
	if mode != "hidden": _rebuild()

func set_opacity(value: float) -> void:
	if not is_finite(value): return
	opacity = clampf(value,0.0,1.0); material.set_shader_parameter("opacity",opacity)

func set_stale(value: bool) -> void:
	stale = value; visible = mode != "hidden" and not stale

static func _world(point: Vector3) -> Vector3: return Vector3(point.x,point.z,-point.y)

func _rebuild() -> void:
	var across: Array = [0,1] if axis == 2 else ([0,2] if axis == 1 else [1,2])
	var u: int = across[0]; var v: int = across[1]
	cell = clampi(floori((positions[axis]-field.origin[axis])/field.cs),0,field.dims[axis]-1)
	if _texture_axis != axis or _texture_cell != cell:
		var image: Image = cell_image(axis,cell)
		if texture and texture.get_width() == image.get_width() and texture.get_height() == image.get_height(): texture.update(image)
		else: texture = ImageTexture.create_from_image(image); material.set_shader_parameter("cell_data",texture)
		_texture_axis = axis; _texture_cell = cell
		var hash := HashingContext.new(); hash.start(HashingContext.HASH_SHA256); hash.update(image.get_data()); _texture_digest = hash.finish().hex_encode()
	var vertices := PackedVector3Array(); var uv := PackedVector2Array()
	for corner: Vector2i in [Vector2i(0,0),Vector2i(1,0),Vector2i(0,1),Vector2i(1,1)]:
		var point := Vector3.ZERO; point[axis] = positions[axis]
		point[u] = bounds.position[u] if corner.x == 0 else bounds.end[u]
		point[v] = bounds.position[v] if corner.y == 0 else bounds.end[v]
		vertices.append(_world(point))
		uv.append(Vector2((point[u]-field.origin[u])/(field.dims[u]*field.cs),(point[v]-field.origin[v])/(field.dims[v]*field.cs)))
	var arrays: Array = []; arrays.resize(Mesh.ARRAY_MAX)
	arrays[Mesh.ARRAY_VERTEX] = vertices; arrays[Mesh.ARRAY_TEX_UV] = uv; arrays[Mesh.ARRAY_INDEX] = PackedInt32Array([0,1,2,2,1,3])
	var mesh := ArrayMesh.new(); mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES,arrays); plane.mesh = mesh
	record = {"axis":mode,"position_m":positions[axis],"cell_index":cell,"cell_center_m":field.origin[axis]+(cell+.5)*field.cs,"cell_size_m":field.cs,"texture_size":[texture.get_width(),texture.get_height()],"texture_sha256":_texture_digest,"sampling":"containing-cell; no interpolation","temperature_range_c":[20,45]}

func cell_image(selected_axis: int, selected_cell: int) -> Image:
	var across: Array = [0,1] if selected_axis == 2 else ([0,2] if selected_axis == 1 else [1,2])
	var u: int = across[0]; var v: int = across[1]
	var pixels := PackedFloat32Array(); pixels.resize(field.dims[u]*field.dims[v]*2)
	for row: int in field.dims[v]:
		for column: int in field.dims[u]:
			var ijk := Vector3i.ZERO; ijk[selected_axis] = selected_cell; ijk[u] = column; ijk[v] = row
			var source: int = ijk.x+field.dims.x*(ijk.y+field.dims.y*ijk.z)
			var dest: int = 2*(column+field.dims[u]*row)
			pixels[dest] = field.temperature[source]; pixels[dest+1] = 0.0 if field.solid[source] else 1.0
	return Image.create_from_data(field.dims[u],field.dims[v],false,Image.FORMAT_RGF,pixels.to_byte_array())

func summary() -> Dictionary:
	return {"provenance":"solver","field_sha256":field.sha256,"input_sha256":field.header.inputSha256,"mode":mode,"visible":visible,"stale":stale,"opacity":opacity,"section":record.duplicate(true)}

func _exit_tree() -> void:
	if material: material.set_shader_parameter("cell_data",null)
	texture = null
