extends SceneTree
const Reflections=preload("res://scripts/fidelity_reflections.gd")
const Contract=preload("res://scripts/fidelity_contract.gd")
const Analysis=preload("res://scripts/fidelity_analysis.gd")
var output:String=""
var controller:Node3D
var checks:Dictionary={}
func _initialize()->void:
	for arg:String in OS.get_cmdline_user_args():
		if arg.begins_with("--output="):output=arg.trim_prefix("--output=")
	call_deferred("_run")
func _plain(colour:Color)->StandardMaterial3D:
	var m:=StandardMaterial3D.new();m.shading_mode=BaseMaterial3D.SHADING_MODE_UNSHADED;m.albedo_color=colour;m.cull_mode=BaseMaterial3D.CULL_DISABLED;return m
func _frames(n:int)->void:
	for i:int in n:
		controller.tick(1.0/60.0)
		# The shiny test sphere is not its own reflected environment. Production retains all physical layers.
		for probe:ReflectionProbe in controller._active.values():probe.cull_mask&=~1
		await RenderingServer.frame_post_draw
func _image(name_:String)->Color:
	await _frames(64)
	var image:Image=root.get_texture().get_image();image.save_png(output.path_join(name_+".png"))
	var colour:=Color(0,0,0,0)
	for y:int in range(124,132):
		for x:int in range(124,132):colour+=image.get_pixel(x,y)/64.0
	return colour
func _run()->void:
	DirAccess.make_dir_recursive_absolute(output);root.size=Vector2i(256,256);root.content_scale_size=Vector2i(256,256)
	var camera:=Camera3D.new();camera.position=Vector3(0,0,4);root.add_child(camera);camera.look_at(Vector3.ZERO);camera.make_current()
	var world:=WorldEnvironment.new();world.environment=Environment.new();world.environment.background_mode=Environment.BG_COLOR;world.environment.background_color=Color.BLACK;world.environment.ambient_light_color=Color.BLACK;root.add_child(world)
	var sphere:=MeshInstance3D.new();var shape:=SphereMesh.new();shape.radius=.6;shape.height=1.2;shape.radial_segments=64;shape.rings=32;sphere.mesh=shape
	var metal:=StandardMaterial3D.new();metal.albedo_color=Color.WHITE;metal.metallic=1;metal.roughness=.02;sphere.material_override=metal;root.add_child(sphere)
	var panel:=MeshInstance3D.new();var quad:=QuadMesh.new();quad.size=Vector2(12,12);panel.mesh=quad;panel.position.z=5;panel.layers=2;panel.material_override=_plain(Color.WHITE);root.add_child(panel)
	var overlay:=MeshInstance3D.new();overlay.mesh=quad;overlay.position.z=4.8;overlay.material_override=_plain(Color.RED);Analysis.configure_visual(overlay);root.add_child(overlay)
	var spec:Dictionary={"id":"test","kind":"aisle","sourceIds":["row"],"center":[0,0,0],"size":[16,16,16],"rotationYRad":.25,"capture":[0,0,0]}
	var data:Dictionary={"schema":"aidc.reflection-volumes/1","units":"m","axes":"glTF-y-up","hallId":null,"volumes":[spec]}
	checks.valid_contract=Contract.valid_reflections(data,null)
	var missing:Dictionary=data.duplicate(true);missing.erase("hallId");checks.reject_missing_hall=not Contract.valid_reflections(missing,null)
	var bad:Dictionary=data.duplicate(true);bad.volumes[0].capture=[100,0,0];checks.reject_outside_origin=not Contract.valid_reflections(bad,null)
	bad=data.duplicate(true);bad.volumes.append(spec);checks.reject_duplicate_id=not Contract.valid_reflections(bad,null)
	controller=Reflections.new();root.add_child(controller);controller.configure(data,camera);controller.set_quality("normal",2.0,RenderingServer.get_current_rendering_method())
	var white:Color=await _image("local-white")
	checks.actual_renderer=DisplayServer.get_name()!="headless"
	checks.actual_cubemap=minf(white.r,minf(white.g,white.b))>.35 and absf(white.r-white.g)<.1
	checks.excludes_analysis=controller._active.values().all(func(p:ReflectionProbe)->bool:return p.cull_mask&Analysis.LAYER==0 and p.update_mode==ReflectionProbe.UPDATE_ONCE and p.mesh_lod_threshold==2.0)
	var started:int=controller.captures_started;await _frames(64);checks.static_no_recapture=controller.captures_started==started
	controller.set_mode("hall");var disabled:Color=await _image("hall-black")
	checks.mode_removes_locals=controller.summary().active==0 and maxf(disabled.r,maxf(disabled.g,disabled.b))<.1
	panel.material_override=_plain(Color.GREEN);controller.set_mode("local");var green:Color=await _image("local-green")
	checks.refresh_captures_physical_change=green.g>green.r+.15 and green.g>green.b+.15
	# Exercise quality budgets, fixed-capture selection, movement hysteresis and full geometry on the same controller.
	var many:Dictionary=data.duplicate(true);many.volumes=[]
	for i:int in 8:
		var item:Dictionary=spec.duplicate(true);item.id="region-"+str(i);item.center=[i*3,0,0];item.capture=[i*3,0,0];item.size=[5,12,12];many.volumes.append(item)
	controller.configure(many,camera);controller.set_quality("high",0.0,RenderingServer.get_current_rendering_method());await _frames(100)
	var high:Dictionary=controller.summary();var limit:int=4 if RenderingServer.get_current_rendering_method()=="forward_plus" else 1
	checks.bounded_high=high.budget==limit and high.active==limit and high.pending==0
	checks.full_lod=controller._active.values().all(func(p:ReflectionProbe)->bool:return p.mesh_lod_threshold==0.0)
	var before:Array=controller._active.keys();camera.position.x=18;await _frames(100)
	checks.camera_selects_new_fixed_regions=controller._active.keys()!=before and controller.summary().active<=limit
	started=controller.captures_started;camera.position.x+=.01;await _frames(100);checks.small_motion_keeps_cache=controller.captures_started==started
	checks.source_unchanged=data.volumes.size()==1 and spec.capture==[0,0,0]
	var pixels:Dictionary={"white":[white.r,white.g,white.b],"disabled":[disabled.r,disabled.g,disabled.b],"green":[green.r,green.g,green.b]}
	var passed:bool=checks.values().all(func(v:bool)->bool:return v)
	var report:Dictionary={"passed":passed,"checks":checks,"pixels":pixels,"high":high,"moved":controller.summary(),"adapter":RenderingServer.get_video_adapter_name(),"renderer":RenderingServer.get_current_rendering_method()}
	var file:=FileAccess.open(output.path_join("reflections.json"),FileAccess.WRITE);file.store_string(JSON.stringify(report,"\t"));file.close();print(JSON.stringify(report))
	for child:Node in root.get_children():child.free()
	for i:int in 4:await process_frame
	quit(0 if passed else 1)
