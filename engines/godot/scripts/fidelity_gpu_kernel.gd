extends RefCounted
## All device operations run on the render thread. This object outlives a deleted scene node
## until its queued cleanup completes; no scene node is captured by render-thread callbacks.
signal initialized(result: Dictionary)
signal snapshot_ready(result: Dictionary)
signal released(result: Dictionary)
const CAPACITY: int = 20000
const WIDTH: int = 256
const HEIGHT: int = 79
var _rd: RenderingDevice
var _buffers: Array[RID] = []
var _images: Array[RID] = []
var _shader: RID
var _pipeline: RID
var _uniforms: RID
var _configuration: Dictionary = {}
var _source_lengths: Array[int] = []
var ready: bool = false
var disposed: bool = false
var readbacks: int = 0
var dispatches: int = 0
var shader_sha256: String = ""

static func configuration(field: RefCounted, seeds: PackedInt32Array) -> Dictionary:
	var shader: String = FileAccess.get_file_as_string("res://shaders/fidelity_flow_compute.glsl").replace("#[compute]","")
	shader = shader.replace('#include "fidelity_advection.glslinc"',FileAccess.get_file_as_string("res://shaders/fidelity_advection.glslinc"))
	return {"shader":shader,"dims":field.dims,"origin":field.origin,"cs":field.cs,"max_speed":field.max_speed,"seeds":seeds,"arrays":[field.temperature.to_byte_array(),field.velocity.to_byte_array(),field.solid,field.faces[0],field.faces[1],field.faces[2]]}

func initialize(configuration: Dictionary) -> void:
	_configuration = configuration
	_rd = RenderingServer.get_rendering_device()
	if not _rd:
		initialized.emit({"ok":false,"error":"RenderingDevice compute is unavailable"}); return
	var source := RDShaderSource.new(); source.source_compute = configuration.shader
	var spirv: RDShaderSPIRV = _rd.shader_compile_spirv_from_source(source)
	var error: String = spirv.get_stage_compile_error(RenderingDevice.SHADER_STAGE_COMPUTE)
	if not error.is_empty():
		initialized.emit({"ok":false,"error":error}); return
	_shader = _rd.shader_create_from_spirv(spirv)
	if not _shader.is_valid(): initialized.emit({"ok":false,"error":"Failed to create compute shader"}); return
	_pipeline = _rd.compute_pipeline_create(_shader)
	var hash := HashingContext.new(); hash.start(HashingContext.HASH_SHA256); hash.update(configuration.shader.to_utf8_buffer()); shader_sha256 = hash.finish().hex_encode()
	for original: PackedByteArray in configuration.arrays:
		_source_lengths.append(original.size())
		var bytes: PackedByteArray = original.duplicate(); bytes.resize(maxi(4,int(ceil(float(bytes.size())/4.0))*4))
		_buffers.append(_rd.storage_buffer_create(bytes.size(),bytes))
	var seed_bytes: PackedByteArray = configuration.seeds.to_byte_array()
	seed_bytes.resize(maxi(4,seed_bytes.size()))
	_buffers.append(_rd.storage_buffer_create(seed_bytes.size(),seed_bytes))
	_buffers.append(_rd.storage_buffer_create(CAPACITY*48))
	for _image: int in 2:
		var format := RDTextureFormat.new()
		format.texture_type = RenderingDevice.TEXTURE_TYPE_2D; format.format = RenderingDevice.DATA_FORMAT_R32G32B32A32_SFLOAT
		format.width = WIDTH; format.height = HEIGHT; format.depth = 1; format.array_layers = 1; format.mipmaps = 1
		format.usage_bits = RenderingDevice.TEXTURE_USAGE_STORAGE_BIT|RenderingDevice.TEXTURE_USAGE_SAMPLING_BIT|RenderingDevice.TEXTURE_USAGE_CAN_COPY_FROM_BIT
		var blank := PackedByteArray(); blank.resize(WIDTH*HEIGHT*16)
		var data: Array[PackedByteArray] = [blank]
		_images.append(_rd.texture_create(format,RDTextureView.new(),data))
	var uniforms: Array[RDUniform] = []
	for index: int in _buffers.size():
		var binding := RDUniform.new(); binding.uniform_type = RenderingDevice.UNIFORM_TYPE_STORAGE_BUFFER; binding.binding = index; binding.add_id(_buffers[index]); uniforms.append(binding)
	for index: int in _images.size():
		var binding := RDUniform.new(); binding.uniform_type = RenderingDevice.UNIFORM_TYPE_IMAGE; binding.binding = 8+index; binding.add_id(_images[index]); uniforms.append(binding)
	_uniforms = _rd.uniform_set_create(uniforms,_shader,0)
	ready = _pipeline.is_valid() and _uniforms.is_valid()
	initialized.emit({"ok":ready,"error":"" if ready else "Failed to bind compute resources","head":_images[0],"previous":_images[1],"shader_sha256":shader_sha256})

func dispatch(count: int, seconds: float, mode: int = 0) -> void:
	if disposed or not ready or count <= 0 or count > CAPACITY: return
	var push := PackedByteArray(); push.resize(64)
	var dims: Vector3i = _configuration.dims; var origin: Vector3 = _configuration.origin
	for i: int in 3: push.encode_s32(i*4,dims[i]); push.encode_float(16+i*4,origin[i])
	push.encode_s32(12,count); push.encode_float(28,float(_configuration.cs))
	push.encode_float(32,seconds); push.encode_float(36,float(_configuration.max_speed)); push.encode_float(40,float(_configuration.seeds.size()))
	push.encode_s32(48,WIDTH); push.encode_s32(52,HEIGHT); push.encode_s32(56,mode)
	var list: int = _rd.compute_list_begin()
	_rd.compute_list_bind_compute_pipeline(list,_pipeline)
	_rd.compute_list_bind_uniform_set(list,_uniforms,0)
	_rd.compute_list_set_push_constant(list,push,push.size())
	_rd.compute_list_dispatch(list,int(ceil(float(count)/64.0)),1,1)
	_rd.compute_list_end()
	dispatches += 1

func run_queries(records: PackedByteArray, count: int) -> void:
	if disposed or not ready or count < 1 or count > CAPACITY or records.size() != count*48: snapshot_ready.emit({"ok":false}); return
	_rd.buffer_update(_buffers[7],0,records.size(),records)
	dispatch(count,0.0,2)
	snapshot(count,false)

## Diagnostic only: this readback is never called by ordinary playback or summary().
func snapshot(count: int, inputs: bool = false, images: bool = false) -> void:
	if disposed or not ready or count < 0 or count > CAPACITY: snapshot_ready.emit({"ok":false}); return
	var data := PackedByteArray()
	if count > 0: data = _rd.buffer_get_data(_buffers[7],0,count*48); readbacks += 1
	var hashes: Array[String] = []
	if inputs:
		for i: int in 6:
			var hash := HashingContext.new(); hash.start(HashingContext.HASH_SHA256)
			hash.update(_rd.buffer_get_data(_buffers[i],0,_source_lengths[i])); hashes.append(hash.finish().hex_encode())
			readbacks += 1
	var textures: Array[PackedByteArray] = []
	if images:
		for image: RID in _images: textures.append(_rd.texture_get_data(image,0)); readbacks += 1
	snapshot_ready.emit({"ok":true,"records":data,"input_hashes":hashes,"images":textures,"dispatches":dispatches,"readbacks":readbacks,"shader_sha256":shader_sha256})

func render_probe(records: PackedByteArray, count: int) -> void:
	if disposed or not ready or count < 1 or count > CAPACITY or records.size() != count*48: snapshot_ready.emit({"ok":false}); return
	_rd.buffer_update(_buffers[7],0,records.size(),records)
	dispatch(count,0.0,0)
	snapshot(count,false,true)

func dispose() -> void:
	if disposed: return
	disposed = true; ready = false
	if not _rd: return
	var buffers: int = _buffers.size(); var images: int = _images.size()
	if _uniforms.is_valid(): _rd.free_rid(_uniforms)
	if _pipeline.is_valid(): _rd.free_rid(_pipeline)
	if _shader.is_valid(): _rd.free_rid(_shader)
	for buffer: RID in _buffers: _rd.free_rid(buffer)
	for texture: RID in _images: _rd.free_rid(texture)
	_buffers.clear(); _images.clear(); _rd = null
	released.emit({"buffers":buffers,"images":images,"disposed":true})
