extends SceneTree
const Reflections=preload("res://scripts/fidelity_reflections.gd")
var checks:Dictionary={}
var output:String=""
var records:Array=[]
func _initialize()->void:
	for arg:String in OS.get_cmdline_user_args():
		if arg.begins_with("--output="):output=arg.trim_prefix("--output=")
	call_deferred("_run")
func _frames(n:int=20)->void:
	for i:int in n:await RenderingServer.frame_post_draw
func _mean()->float:
	var img:Image=root.get_texture().get_image();var sum:float=0;var count:int=0
	for y:int in range(80,160,4):
		for x:int in range(120,280,4):
			var c:Color=img.get_pixel(x,y);sum+=c.r*.2126+c.g*.7152+c.b*.0722;count+=1
	return sum/count
func _run()->void:
	DirAccess.make_dir_recursive_absolute(output);root.size=Vector2i(400,240)
	var scene:=Node3D.new();root.add_child(scene)
	var world:=WorldEnvironment.new();var environment:=Environment.new();world.environment=environment;scene.add_child(world)
	environment.background_mode=Environment.BG_COLOR;environment.background_color=Color(.025,.032,.043)
	environment.ambient_light_source=Environment.AMBIENT_SOURCE_COLOR;environment.ambient_light_color=Color(.60,.66,.74);environment.ambient_light_energy=.28
	var camera:=Camera3D.new();scene.add_child(camera);camera.position=Vector3(0,0,3);camera.current=true
	var panel:=MeshInstance3D.new();var box:=BoxMesh.new();box.size=Vector3(3,2,.05);panel.mesh=box;scene.add_child(panel)
	var material:=StandardMaterial3D.new();material.albedo_color=Color(.35,.4,.45);material.metallic=.25;material.roughness=.6;panel.material_override=material
	await _frames();var baseline:float=_mean()
	var probe:=ReflectionProbe.new();probe.size=Vector3(6,6,8);probe.position=Vector3(0,0,1);probe.interior=true;probe.box_projection=true;scene.add_child(probe)
	await _frames();var automatic:float=_mean()
	var renderer:String=RenderingServer.get_current_rendering_method();var compat:bool=renderer=="gl_compatibility"
	var record:Dictionary=Reflections.configure_ambient(probe,environment,renderer)
	await _frames();var fixed:float=_mean()
	checks.baseline_visible=baseline>.02
	checks.correct_mode=probe.ambient_mode==(ReflectionProbe.AMBIENT_COLOR if compat else ReflectionProbe.AMBIENT_ENVIRONMENT)
	checks.fixed_visible=fixed>.02
	if compat:
		checks.negative_control=automatic<baseline*.1
		checks.source_color=probe.ambient_color==environment.ambient_light_color
		checks.source_energy=is_equal_approx(probe.ambient_color_energy,environment.ambient_light_energy)
	else:checks.forward_unchanged=absf(automatic-fixed)<.002
	records.append({"baseline":baseline,"automatic":automatic,"fixed":fixed,"policy":record})
	var upper:float=fixed;environment.ambient_light_energy=.1
	Reflections.configure_ambient(probe,environment,renderer)
	await _frames();var lower:float=_mean()
	# The explicit-colour workaround follows live colour energy. Forward+ keeps its
	# automatic irradiance path; this test does not assert its cached energy response.
	if compat:checks.energy_changes_pixels=lower<upper*.9
	checks.environment_value_untouched=is_equal_approx(environment.ambient_light_energy,.1)
	probe.hide()
	var controller:=Reflections.new();scene.add_child(controller)
	controller.configure({"volumes":[{"id":"test","center":[0,0,1],"size":[6,6,8],"rotationYRad":0,"capture":[0,0,1]}]},camera,environment)
	controller.set_quality("normal",2,renderer)
	for i:int in 40:controller.tick(1.0/30.0);await _frames(1)
	checks.local_created=controller._active.size()==1
	if controller._active.size()==1:
		var local:ReflectionProbe=controller._active.values()[0]
		checks.local_mode=local.ambient_mode==(ReflectionProbe.AMBIENT_COLOR if compat else ReflectionProbe.AMBIENT_ENVIRONMENT)
		checks.local_visible=_mean()>.005
		if compat:checks.local_source_energy=is_equal_approx(local.ambient_color_energy,.1)
	checks.geometry_unchanged=box.size==Vector3(3,2,.05)
	checks.material_unchanged=material.albedo_color==Color(.35,.4,.45) and material.metallic==.25
	checks.camera_unchanged=camera.position==Vector3(0,0,3)
	var passed:bool=checks.values().all(func(v:bool)->bool:return v)
	var file:=FileAccess.open(output.path_join("reflection-ambient.json"),FileAccess.WRITE);file.store_string(JSON.stringify({"passed":passed,"renderer":renderer,"checks":checks,"records":records,"low_energy":lower},"  "));file.close()
	print(JSON.stringify({"passed":passed,"renderer":renderer,"checks":checks,"records":records,"low_energy":lower}))
	scene.free();await process_frame;quit(0 if passed else 1)
