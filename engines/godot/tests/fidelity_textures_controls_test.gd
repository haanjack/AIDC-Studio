extends SceneTree
const Viewer=preload("res://scripts/fidelity_viewer.gd")
const Textures=preload("res://scripts/fidelity_textures.gd")
var output:String=""
class InputGuard extends Node:
	func _input(_event:InputEvent)->void:get_viewport().set_input_as_handled()
func _initialize()->void:
	for arg:String in OS.get_cmdline_user_args():
		if arg.begins_with("--output="):output=arg.trim_prefix("--output=")
	call_deferred("_run")
func _frames(n:int)->void:
	for i:int in n:await RenderingServer.frame_post_draw
func _sha(bytes:PackedByteArray)->String:
	var h:=HashingContext.new();h.start(HashingContext.HASH_SHA256);h.update(bytes);return h.finish().hex_encode()
func _hashes(field:RefCounted)->Array:
	var result:Array=[]
	for bytes:PackedByteArray in [field.temperature.to_byte_array(),field.velocity.to_byte_array(),field.solid,field.faces[0],field.faces[1],field.faces[2]]:result.append(_sha(bytes))
	return result
func _scalars(material:BaseMaterial3D)->Dictionary:
	var result:Dictionary={}
	for p:Dictionary in material.get_property_list():
		if p.usage&PROPERTY_USAGE_STORAGE and p.name!="texture_filter":
			var value:Variant=material.get(p.name)
			if not value is Object:result[p.name]=value
	return result
func _sample(texture:Texture2D,viewport:SubViewport,quad:ColorRect)->Array:
	quad.material.set_shader_parameter("map",texture);await _frames(3)
	var pixel:Color=viewport.get_texture().get_image().get_pixel(4,4)
	return [roundi(pixel.r*255),roundi(pixel.g*255),roundi(pixel.b*255),roundi(pixel.a*255)]
func _run()->void:
	DirAccess.make_dir_recursive_absolute(output);var viewer:=Viewer.new();root.add_child(viewer)
	while viewer.features.is_empty() or viewer._gi_preparing:await process_frame
	root.add_child(InputGuard.new());viewer.ui.hide();viewer._navigation.enabled=false;await _frames(4)
	if viewer._flow:viewer._flow_pause.button_pressed=true
	var field_before:Dictionary=viewer._flow.summary() if viewer._flow else {};var field_hashes:Array=_hashes(viewer._flow.field) if viewer._flow else []
	var geometry:Dictionary=viewer._inspect(viewer.imported);var camera:Dictionary=viewer._camera_record();var palette:Array=viewer.cable_materials.duplicate(true)
	var checks:Dictionary={"actual_renderer":DisplayServer.get_name()!="headless","all_imports_prepared":viewer._texture_record.generated==viewer.statistics.source_images and viewer._texture_record.failures.is_empty(),"original_level_zero":viewer._texture_record.mip0_preserved}
	var materials:Array[BaseMaterial3D]=viewer._textures._materials;var scalars:Dictionary={};var image_hashes:Dictionary={};var textures:Dictionary={}
	for m:BaseMaterial3D in materials:
		scalars[m.get_instance_id()]=_scalars(m)
		for slot:int in BaseMaterial3D.TEXTURE_MAX:
			var t:Texture2D=m.get_texture(slot)
			if not t or textures.has(t.get_instance_id()):continue
			textures[t.get_instance_id()]=t;var image:Image=t.get_image();image_hashes[t.get_instance_id()]=_sha(image.get_data())
			checks["texture-"+str(textures.size())]=image.get_width()==1 and image.get_height()==1 or image.has_mipmaps()
	var records:Array=[];var signature:String=viewer._texture_record.signature;var generation_time:float=viewer._texture_record.prepare_ms
	for quality:String in ["normal","high","normal"]:
		await viewer._set_profile(quality);await _frames(24)
		var advanced:bool=RenderingServer.get_current_rendering_method()=="forward_plus";var anisotropy:int=8 if quality=="high" and advanced else 4
		checks[quality+"_anisotropy"]=root.anisotropic_filtering_level==(Viewport.ANISOTROPY_8X if anisotropy==8 else Viewport.ANISOTROPY_4X) and viewer.features.texture_sampling.sampling.anisotropy==anisotropy
		checks[quality+"_retained_pyramids"]=viewer._texture_record.signature==signature and viewer._texture_record.prepare_ms==generation_time
		for m:BaseMaterial3D in materials:
			checks[quality+"_material_scalars"]=_scalars(m)==scalars[m.get_instance_id()] and checks.get(quality+"_material_scalars",true)
			checks[quality+"_samplers"]=m.texture_filter in [BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS_ANISOTROPIC,BaseMaterial3D.TEXTURE_FILTER_NEAREST_WITH_MIPMAPS_ANISOTROPIC] and checks.get(quality+"_samplers",true)
		for id:int in textures:checks[quality+"_texture_bytes"]=_sha(textures[id].get_image().get_data())==image_hashes[id] and checks.get(quality+"_texture_bytes",true)
		records.append(viewer._texture_record.duplicate(true));root.get_texture().get_image().save_png(output.path_join(quality+".png"))
	var checker:=Image.create_empty(2,2,false,Image.FORMAT_RGBA8);checker.fill(Color.BLACK);checker.set_pixel(0,0,Color.WHITE);checker.set_pixel(1,1,Color.WHITE)
	var shared:=ImageTexture.create_from_image(checker);var material:=StandardMaterial3D.new();material.albedo_texture=shared;material.roughness_texture=shared;material.albedo_color=Color(.2,.3,.4,.8);material.roughness=.37;material.texture_repeat=false
	var marker_image:=Image.create_empty(2,2,false,Image.FORMAT_RF);marker_image.fill(Color(.123,0,0,1));var marker:=ImageTexture.create_from_image(marker_image)
	var shader_material:=ShaderMaterial.new();shader_material.shader=Shader.new();shader_material.shader.code="shader_type spatial; uniform sampler2D numerical_field; void fragment(){ALBEDO=vec3(texture(numerical_field,UV).r);}"
	shader_material.set_shader_parameter("numerical_field",marker)
	var untextured:=StandardMaterial3D.new();untextured.texture_filter=BaseMaterial3D.TEXTURE_FILTER_NEAREST
	var before:Dictionary=_scalars(material);var prepared:=Textures.new();var variant:Dictionary=prepared.prepare([material,shader_material,untextured])
	checks.shared_semantics_split=variant.mode_variants==2 and material.albedo_texture!=material.roughness_texture and _sha(shared.get_image().get_data())==_sha(checker.get_data())
	checks.variant_scalars_unchanged=_scalars(material)==before;checks.numeric_shader_ignored=shader_material.get_shader_parameter("numerical_field")==marker and marker.get_image().get_data()==marker_image.get_data() and not marker.get_image().has_mipmaps()
	prepared.apply_quality(root,"normal",RenderingServer.get_current_rendering_method());checks.untextured_sampler_unchanged=untextured.texture_filter==BaseMaterial3D.TEXTURE_FILTER_NEAREST
	var again:Dictionary=prepared.prepare([material,shader_material,untextured]);checks.idempotent=again.generated==0 and again.retained==2 and again.signature==variant.signature
	var probe:=SubViewport.new();probe.size=Vector2i(8,8);probe.transparent_bg=true;probe.use_hdr_2d=false;probe.render_target_update_mode=SubViewport.UPDATE_ALWAYS;root.add_child(probe)
	var quad:=ColorRect.new();quad.size=Vector2(8,8);var shader:=ShaderMaterial.new();shader.shader=Shader.new();shader.shader.code="shader_type canvas_item; render_mode unshaded,blend_disabled; uniform sampler2D map:filter_linear_mipmap,repeat_disable; void fragment(){COLOR=textureLod(map,vec2(.5),1.0);}"
	quad.material=shader;probe.add_child(quad)
	var pixels:Dictionary={"srgb_mip":await _sample(material.albedo_texture,probe,quad),"linear_mip":await _sample(material.roughness_texture,probe,quad),"no_mip_control":await _sample(shared,probe,quad)}
	checks.actual_gpu_srgb_mip=abs(int(pixels.srgb_mip[0])-188)<=2;checks.actual_gpu_linear_mip=abs(int(pixels.linear_mip[0])-128)<=2
	checks.actual_gpu_negative_control=abs(int(pixels.srgb_mip[0])-int(pixels.no_mip_control[0]))>40
	checks.actual_gpu_raw_control=abs(int(pixels.no_mip_control[0])-128)<=2
	probe.get_texture().get_image().save_png(output.path_join("mip-probe.png"));probe.free()
	checks.geometry=viewer._inspect(viewer.imported)==geometry;checks.pose=viewer._camera_record()==camera;checks.palette=viewer.cable_materials==palette
	var field_after:Dictionary={}
	if viewer._flow:
		field_after=viewer._flow.summary();checks.field_arrays=_hashes(viewer._flow.field)==field_hashes
		checks.field_paused=field_after.paused and field_after.elapsed_seconds==field_before.elapsed_seconds and field_after.field_sha256==field_before.field_sha256 and field_after.count==field_before.count
		if field_after.has("diagnostic_readbacks"):checks.zero_field_diagnostic_readbacks=field_after.diagnostic_readbacks==0
	var passed:bool=checks.values().all(func(v:bool)->bool:return v);var report:Dictionary={"passed":passed,"checks":checks,"source_sha256":viewer.manifest.scene.sha256,"geometry":geometry,"sampling":records,"gpu_pixels":pixels,"shared_variant":variant,"field_before":field_before,"field_after":field_after,"field_hashes":field_hashes,"adapter":RenderingServer.get_video_adapter_name(),"renderer":RenderingServer.get_current_rendering_method()}
	var f:=FileAccess.open(output.path_join("texture-controls.json"),FileAccess.WRITE);f.store_string(JSON.stringify(report,"\t"));f.close();print(JSON.stringify({"passed":passed,"checks":checks.size(),"pixels":pixels,"output":output}))
	textures.clear();materials.clear();prepared._materials.clear();prepared=null
	material.albedo_texture=null;material.roughness_texture=null;material=null;shader_material.set_shader_parameter("numerical_field",null);shader_material=null
	shader.set_shader_parameter("map",null);shader=null;shared=null;marker=null;untextured=null
	viewer.free();await _frames(4);quit(0 if passed else 2)
