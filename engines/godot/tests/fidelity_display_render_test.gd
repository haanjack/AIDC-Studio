extends SceneTree
const Display=preload("res://scripts/fidelity_display.gd")
var output:String=""
func _initialize()->void:
	for arg:String in OS.get_cmdline_user_args():
		if arg.begins_with("--output="):output=arg.trim_prefix("--output=")
	call_deferred("_run")
func _frames(n:int)->void:
	for i:int in n:await RenderingServer.frame_post_draw
func _capture(name_:String)->Array:
	await _frames(16);var image:Image=root.get_texture().get_image();image.save_png(output.path_join(name_+".png"))
	var values:Array=[]
	for x:int in [32,96,160,224]:
		var c:Color=image.get_pixel(x,64);values.append(c.r*.2126+c.g*.7152+c.b*.0722)
	return values
func _run()->void:
	DirAccess.make_dir_recursive_absolute(output);root.size=Vector2i(256,128);root.content_scale_size=Vector2i(256,128)
	var camera:=Camera3D.new();camera.position.z=2;camera.projection=Camera3D.PROJECTION_ORTHOGONAL;camera.size=2;root.add_child(camera);camera.make_current()
	var world:=WorldEnvironment.new();world.environment=Environment.new();world.environment.background_mode=Environment.BG_COLOR;world.environment.background_color=Color.BLACK;root.add_child(world)
	var shader:=Shader.new();shader.code="shader_type spatial; render_mode unshaded; uniform float radiance; void fragment(){ALBEDO=vec3(radiance);}"
	for i:int in 4:
		var mesh:=MeshInstance3D.new();var quad:=QuadMesh.new();quad.size=Vector2(.98,1.98);mesh.mesh=quad;mesh.position.x=-1.5+i
		var mat:=ShaderMaterial.new();mat.shader=shader;mat.set_shader_parameter("radiance",[.18,1.0,3.2,6.0][i]);mesh.material_override=mat;root.add_child(mesh)
	var env:Environment=world.environment;env.tonemap_mode=Environment.TONE_MAPPER_ACES;env.tonemap_white=1.0
	var legacy:Array=await _capture("legacy-aces-white1")
	var configured:Dictionary=Display.apply(env,"auto",0,RenderingServer.get_current_rendering_method())
	var automatic:Array=await _capture("automatic")
	var brighter:Dictionary=Display.apply(env,"auto",1,RenderingServer.get_current_rendering_method())
	var raised:Array=await _capture("plus1ev")
	var requested:Dictionary=Display.apply(env,"agx",0,RenderingServer.get_current_rendering_method())
	var checks:Dictionary={"actual_renderer":DisplayServer.get_name()!="headless","auto_effective":configured.effective==("agx" if RenderingServer.get_current_rendering_method()=="forward_plus" else "aces"),"ev_doubles_radiance":brighter.exposure_multiplier==2.0 and raised[0]>automatic[0]+.025,"manual_agx_fallback":requested.fallback==(RenderingServer.get_current_rendering_method()!="forward_plus"),"restrained_glow":env.glow_bloom==0 and absf(env.glow_intensity-.2)<.000001}
	if RenderingServer.get_current_rendering_method()=="forward_plus":
		checks.highlight_rolloff=legacy[2]>.99 and automatic[2]<.98 and automatic[3]>automatic[2]+.02
		checks.shadow_preserved=automatic[0]>.12 and automatic[0]<.65
	var passed:bool=checks.values().all(func(v:bool)->bool:return v)
	var report:Dictionary={"passed":passed,"checks":checks,"radiance":[.18,1,3.2,6],"legacy":legacy,"automatic":automatic,"plus1ev":raised,"display":configured,"renderer":RenderingServer.get_current_rendering_method(),"adapter":RenderingServer.get_video_adapter_name()}
	var file:=FileAccess.open(output.path_join("display-render.json"),FileAccess.WRITE);file.store_string(JSON.stringify(report,"\t"));file.close();print(JSON.stringify(report))
	for child:Node in root.get_children():child.free()
	await _frames(4);quit(0 if passed else 1)
