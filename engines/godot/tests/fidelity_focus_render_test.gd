extends SceneTree
const Focus=preload("res://scripts/fidelity_focus.gd")
var output:String=""
func _initialize()->void:
	for arg:String in OS.get_cmdline_user_args():
		if arg.begins_with("--output="):output=arg.trim_prefix("--output=")
	call_deferred("_run")
func _frames(n:int)->void:
	for i:int in n:await RenderingServer.frame_post_draw
func _picture(name_:String)->Image:
	await _frames(24);var image:Image=root.get_texture().get_image();image.save_png(output.path_join(name_+".png"));return image
func _energy(image:Image,rect:Rect2i)->float:
	var total:float=0
	for y:int in range(rect.position.y,rect.end.y):
		for x:int in range(rect.position.x,rect.end.x-1):total+=absf(image.get_pixel(x,y).r-image.get_pixel(x+1,y).r)
	return total/(rect.get_area()-rect.size.y)
func _delta(a:Image,b:Image,rect:Rect2i)->float:
	var total:float=0
	for y:int in range(rect.position.y,rect.end.y):
		for x:int in range(rect.position.x,rect.end.x):total+=absf(a.get_pixel(x,y).r-b.get_pixel(x,y).r)
	return total/rect.get_area()
func _run()->void:
	DirAccess.make_dir_recursive_absolute(output);root.size=Vector2i(512,256);root.content_scale_size=Vector2i(512,256)
	var camera:=Camera3D.new();camera.fov=60;camera.near=.05;camera.far=100;root.add_child(camera);camera.make_current()
	var world:=WorldEnvironment.new();world.environment=Environment.new();world.environment.background_mode=Environment.BG_COLOR;world.environment.background_color=Color(.2,.2,.2);root.add_child(world)
	var shader:=Shader.new();shader.code="shader_type spatial; render_mode unshaded; void fragment(){float c=mod(floor(UV.x*64.0)+floor(UV.y*32.0),2.0);ALBEDO=vec3(c*.8+.1);}"
	for rear:bool in [false,true]:
		var node:=MeshInstance3D.new();var quad:=QuadMesh.new();quad.size=Vector2(.8,.8)*(4 if rear else 1);node.mesh=quad;node.position=Vector3(2,0,-8) if rear else Vector3(-.5,0,-2)
		var mat:=ShaderMaterial.new();mat.shader=shader;node.material_override=mat;root.add_child(node)
	var focus:=Focus.new();focus.configure(camera,RenderingServer.get_current_rendering_method());focus.apply("off",2.0,.025)
	var baseline:Image=await _picture("off");var transform:Transform3D=camera.global_transform
	focus.apply("manual",2.0,.025);focus.tick(Vector3(0,0,-2),false);var blurred:Image=await _picture("manual-2m")
	var foreground:=Rect2i(Vector2i(camera.unproject_position(Vector3(-.5,0,-2)))-Vector2i(30,30),Vector2i(60,60))
	var background:=Rect2i(Vector2i(camera.unproject_position(Vector3(2,0,-8)))-Vector2i(30,30),Vector2i(60,60))
	var front_delta:float=_delta(baseline,blurred,foreground);var rear_before:float=_energy(baseline,background);var rear_after:float=_energy(blurred,background)
	var checks:Dictionary={"actual_renderer":DisplayServer.get_name()!="headless","camera_preserved":camera.global_transform==transform and absf(camera.fov-60)<.000001 and absf(camera.near-.05)<.000001 and camera.far==100,"no_near_blur":not focus.attributes.dof_blur_near_enabled,"neutral_exposure":not focus.attributes.auto_exposure_enabled and focus.attributes.exposure_multiplier==1}
	if RenderingServer.get_current_rendering_method()=="forward_plus":
		checks.foreground_readable=front_delta<.015
		checks.background_blurred=rear_before>.15 and rear_after<rear_before*.85
		checks.first_manual_distance=absf(focus.attributes.dof_blur_far_distance-2.8)<.000001
		focus.apply("target",2,.025);focus.tick(Vector3(0,0,-5),false);checks.target_focus=focus.distance==5
		focus.tick(Vector3(0,0,-20),true);checks.walk_lookahead=focus.distance==2.5
	else:checks.fallback_sharp=focus.summary().fallback and camera.attributes==null and front_delta==0 and rear_before==rear_after
	focus.apply("off",2,.025);var restored:Image=await _picture("restored")
	checks.off_removes_attributes=camera.attributes==null
	checks.off_restores_pixels=_delta(baseline,restored,Rect2i(0,0,512,256))<.00001
	var passed:bool=checks.values().all(func(v:bool)->bool:return v)
	var report:Dictionary={"passed":passed,"checks":checks,"foreground_delta":front_delta,"background_edge_energy":[rear_before,rear_after],"renderer":RenderingServer.get_current_rendering_method(),"adapter":RenderingServer.get_video_adapter_name()}
	var file:=FileAccess.open(output.path_join("focus-render.json"),FileAccess.WRITE);file.store_string(JSON.stringify(report,"\t"));file.close();print(JSON.stringify(report))
	for child:Node in root.get_children():child.free()
	await _frames(4);quit(0 if passed else 1)
