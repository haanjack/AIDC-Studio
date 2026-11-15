extends RefCounted
## Physical GLTF materials only. Numerical field textures never enter this module.
const POLICY:String="aidc.asset-mipmaps/1"
var _materials:Array[BaseMaterial3D]=[]
var _filters:Dictionary={}
static var _decode:PackedFloat32Array=PackedFloat32Array()
static var _encode:PackedByteArray=PackedByteArray()

static func _tables()->void:
	if not _decode.is_empty():return
	_decode.resize(256);_encode.resize(65536)
	for i:int in 256:
		var s:float=i/255.0;_decode[i]=s/12.92 if s<=.04045 else pow((s+.055)/1.055,2.4)
	for i:int in 65536:
		var linear:float=i/65535.0;var s:float=12.92*linear if linear<=.0031308 else 1.055*pow(linear,1.0/2.4)-.055
		_encode[i]=clampi(roundi(s*255),0,255)

static func _sha(bytes:PackedByteArray)->String:
	var h:=HashingContext.new();h.start(HashingContext.HASH_SHA256);h.update(bytes);return h.finish().hex_encode()

static func build_image(source:Image,mode:String)->Dictionary:
	var image:Image=source.duplicate()
	if image.has_mipmaps() or image.get_width()==1 and image.get_height()==1:return {"ok":true,"image":image,"generated":false}
	if mode!="srgb":
		var error:Error=image.generate_mipmaps(mode=="normal")
		return {"ok":error==OK,"image":image,"generated":error==OK,"error":error}
	if image.get_format() not in [Image.FORMAT_RGB8,Image.FORMAT_RGBA8]:return {"ok":false,"error":"Unsupported sRGB source format"}
	_tables()
	var channels:int=4 if image.get_format()==Image.FORMAT_RGBA8 else 3
	var base:PackedByteArray=image.get_data();var pixels:int=image.get_width()*image.get_height()
	var linear:PackedFloat32Array=PackedFloat32Array();linear.resize(pixels*4)
	for i:int in pixels:
		var a:float=base[i*channels+3]/255.0 if channels==4 else 1.0
		linear[i*4]=_decode[base[i*channels]]*a;linear[i*4+1]=_decode[base[i*channels+1]]*a;linear[i*4+2]=_decode[base[i*channels+2]]*a;linear[i*4+3]=a
	var floating:=Image.create_from_data(image.get_width(),image.get_height(),false,Image.FORMAT_RGBAF,linear.to_byte_array())
	var error:Error=floating.generate_mipmaps(false)
	if error!=OK:return {"ok":false,"error":error}
	linear=floating.get_data().to_float32_array()
	var output:PackedByteArray=base.duplicate();output.resize(linear.size()/4*channels)
	# Preserve original level zero byte-for-byte. Decode/filter in float linear light,
	# with premultiplied alpha, and re-encode only the smaller levels as straight sRGB.
	for i:int in range(pixels,linear.size()/4):
		var a:float=linear[i*4+3];var inverse:float=1.0/a if a>.000001 else 0.0
		for c:int in 3:output[i*channels+c]=_encode[clampi(roundi(linear[i*4+c]*inverse*65535),0,65535)]
		if channels==4:output[i*4+3]=clampi(roundi(a*255),0,255)
	return {"ok":true,"image":Image.create_from_data(image.get_width(),image.get_height(),true,image.get_format(),output),"generated":true}

static func _mode(slot:int)->String:
	if slot in [BaseMaterial3D.TEXTURE_ALBEDO,BaseMaterial3D.TEXTURE_EMISSION,BaseMaterial3D.TEXTURE_DETAIL_ALBEDO]:return "srgb"
	if slot in [BaseMaterial3D.TEXTURE_NORMAL,BaseMaterial3D.TEXTURE_DETAIL_NORMAL]:return "normal"
	return "linear"

func prepare(materials:Array[Material])->Dictionary:
	_materials.clear();_filters.clear()
	var started:int=Time.get_ticks_usec();var textures:Dictionary={};var seen:Dictionary={}
	for material:Material in materials:
		if not material is BaseMaterial3D or seen.has(material.get_instance_id()):continue
		seen[material.get_instance_id()]=true
		var textured:bool=false
		for slot:int in BaseMaterial3D.TEXTURE_MAX:
			var texture:Texture2D=material.get_texture(slot)
			if not texture:continue
			textured=true
			var key:int=texture.get_instance_id();var mode:String=_mode(slot)
			if not textures.has(key):textures[key]={"texture":texture,"modes":{}}
			if not textures[key].modes.has(mode):textures[key].modes[mode]=[]
			textures[key].modes[mode].append({"material":material,"slot":slot})
		if textured:_materials.append(material);_filters[material.get_instance_id()]=material.texture_filter
	var generated:int=0;var retained:int=0;var variants:int=0;var failures:Array=[];var identities:Array[String]=[];var modes:Dictionary={}
	for item:Dictionary in textures.values():
		var source:Image=item.texture.get_image()
		if not source or source.is_empty():failures.append("Unreadable physical texture");continue
		var base:Image=source.duplicate();base.clear_mipmaps();var hash_:String=_sha(base.get_data())
		for mode:String in item.modes:
			var built:Dictionary=build_image(source,mode)
			if not built.ok:failures.append(str(built.error));continue
			var check:Image=built.image.duplicate();check.clear_mipmaps()
			if _sha(check.get_data())!=hash_:failures.append("Texture level zero changed");continue
			var output:Texture2D=item.texture
			if built.generated:
				if item.modes.size()==1 and output is ImageTexture:(output as ImageTexture).set_image(built.image)
				else:
					output=ImageTexture.create_from_image(built.image);output.resource_name=item.texture.resource_name;variants+=1
				generated+=1
			else:retained+=1
			for use:Dictionary in item.modes[mode]:use.material.set_texture(use.slot,output)
			modes[mode]=int(modes.get(mode,0))+1;identities.append("%s:%s:%s:%s"%[_sha(built.image.get_data()),mode,source.get_width(),source.get_height()])
	identities.sort()
	return {"policy":POLICY,"source_textures":textures.size(),"generated":generated,"retained":retained,"mode_variants":variants,"modes":modes,"failures":failures,"mip0_preserved":true,"signature":(POLICY+JSON.stringify(identities)).sha256_text(),"prepare_ms":(Time.get_ticks_usec()-started)/1000.0}

func apply_quality(viewport:Viewport,profile:String,renderer:String)->Dictionary:
	var high:bool=profile=="high" and renderer=="forward_plus"
	viewport.anisotropic_filtering_level=Viewport.ANISOTROPY_8X if high else Viewport.ANISOTROPY_4X
	for material:BaseMaterial3D in _materials:
		var original:int=_filters[material.get_instance_id()]
		material.texture_filter=BaseMaterial3D.TEXTURE_FILTER_NEAREST_WITH_MIPMAPS_ANISOTROPIC if original in [BaseMaterial3D.TEXTURE_FILTER_NEAREST,BaseMaterial3D.TEXTURE_FILTER_NEAREST_WITH_MIPMAPS,BaseMaterial3D.TEXTURE_FILTER_NEAREST_WITH_MIPMAPS_ANISOTROPIC] else BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS_ANISOTROPIC
	return {"anisotropy":8 if high else 4,"filter":"mipmaps+anisotropic","materials":_materials.size()}
