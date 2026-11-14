extends SceneTree
const Analysis=preload("res://scripts/fidelity_analysis.gd")
var output:String=""
var viewport:Viewport
func _initialize()->void:
	for arg:String in OS.get_cmdline_user_args():
		if arg.begins_with("--output="):output=arg.trim_prefix("--output=")
	call_deferred("_run")
func _plain(colour:Color)->StandardMaterial3D:
	var material:=StandardMaterial3D.new();material.shading_mode=BaseMaterial3D.SHADING_MODE_UNSHADED;material.albedo_color=colour;material.cull_mode=BaseMaterial3D.CULL_DISABLED;return material
func _capture(probe:ReflectionProbe,name_:String)->Color:
	# Match the viewer's refresh path, including its initial capture.
	probe.update_mode=ReflectionProbe.UPDATE_ALWAYS
	await RenderingServer.frame_post_draw
	probe.update_mode=ReflectionProbe.UPDATE_ONCE
	for i:int in 32:await RenderingServer.frame_post_draw
	var image:Image=viewport.get_texture().get_image();image.save_png(output.path_join(name_+".png"))
	var colour:=Color(0,0,0,0)
	for y:int in range(image.get_height()/2-4,image.get_height()/2+4):
		for x:int in range(image.get_width()/2-4,image.get_width()/2+4):colour+=image.get_pixel(x,y)/64.0
	return colour
func _run()->void:
	DirAccess.make_dir_recursive_absolute(output)
	viewport=root;root.size=Vector2i(256,256);root.content_scale_size=Vector2i(256,256)
	var camera:=Camera3D.new();camera.position=Vector3(0,0,4);viewport.add_child(camera);camera.look_at(Vector3.ZERO);camera.make_current()
	var environment:=WorldEnvironment.new();environment.environment=Environment.new();environment.environment.background_mode=Environment.BG_COLOR;environment.environment.background_color=Color.BLACK;environment.environment.ambient_light_color=Color.BLACK;viewport.add_child(environment)
	var sphere:=MeshInstance3D.new();var shape:=SphereMesh.new();shape.radius=.6;shape.height=1.2;shape.radial_segments=64;shape.rings=32;sphere.mesh=shape
	var metal:=StandardMaterial3D.new();metal.albedo_color=Color.WHITE;metal.metallic=1;metal.roughness=.02;sphere.material_override=metal;viewport.add_child(sphere)
	var physical:=MeshInstance3D.new();var quad:=QuadMesh.new();quad.size=Vector2(12,12);physical.mesh=quad;physical.material_override=_plain(Color.WHITE);physical.position.z=5;physical.layers=2;viewport.add_child(physical)
	var overlay:=MeshInstance3D.new();overlay.mesh=quad;overlay.material_override=_plain(Color.RED);overlay.position.z=4.8;Analysis.configure_visual(overlay);viewport.add_child(overlay)
	var probe:=ReflectionProbe.new();probe.size=Vector3.ONE*16;probe.interior=true;probe.cull_mask&=~1;viewport.add_child(probe)
	var included:Color=await _capture(probe,"all-layers-red-overlay")
	Analysis.configure_probe(probe);probe.cull_mask&=~1;var excluded:Color=await _capture(probe,"physical-only-white")
	overlay.material_override=_plain(Color.BLUE);var ignored:Color=await _capture(probe,"physical-only-blue-overlay")
	physical.material_override=_plain(Color.GREEN);var changed:Color=await _capture(probe,"physical-only-green")
	var difference:float=Vector3(excluded.r-ignored.r,excluded.g-ignored.g,excluded.b-ignored.b).length()
	var checks:Dictionary={"actual_renderer":DisplayServer.get_name()!="headless","analysis_layer":overlay.layers==Analysis.LAYER,"analysis_no_gi":overlay.gi_mode==GeometryInstance3D.GI_MODE_DISABLED,"analysis_no_shadow":overlay.cast_shadow==GeometryInstance3D.SHADOW_CASTING_SETTING_OFF,"probe_excludes_analysis":probe.cull_mask&Analysis.LAYER==0,"positive_control_overlay_reflects":included.r>included.g+.15 and included.r>included.b+.15,"physical_reflection_retained":minf(excluded.r,minf(excluded.g,excluded.b))>.35 and absf(excluded.r-excluded.g)<.1,"overlay_change_ignored":difference<.02,"physical_change_captured":changed.g>changed.r+.15 and changed.g>changed.b+.15}
	var values:Dictionary={}
	for name_:String in ["included","excluded","ignored","changed"]:
		var colour:Color={"included":included,"excluded":excluded,"ignored":ignored,"changed":changed}[name_];values[name_]=[colour.r,colour.g,colour.b]
	var passed:bool=checks.values().all(func(value:bool)->bool:return value)
	var report:Dictionary={"passed":passed,"checks":checks,"sphere_pixels":values,"renderer":RenderingServer.get_current_rendering_method(),"adapter":RenderingServer.get_video_adapter_name()}
	var file:=FileAccess.open(output.path_join("analysis-reflection.json"),FileAccess.WRITE);file.store_string(JSON.stringify(report,"\t"));file.close();print(JSON.stringify(report))
	for child:Node in viewport.get_children():child.free()
	for i:int in 4:await process_frame
	quit(0 if passed else 1)
