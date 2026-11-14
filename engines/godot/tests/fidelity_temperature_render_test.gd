extends SceneTree
const Field=preload("res://scripts/fidelity_field.gd")
const Temperature=preload("res://scripts/fidelity_temperature.gd")
const Analysis=preload("res://scripts/fidelity_analysis.gd")
var output:String=""
var viewport:SubViewport
var camera:Camera3D
func _initialize()->void:
	for arg:String in OS.get_cmdline_user_args():
		if arg.begins_with("--output="):output=arg.trim_prefix("--output=")
	call_deferred("_run")
func _capture(name_:String)->Image:
	for i:int in 12:await RenderingServer.frame_post_draw
	var image:Image=viewport.get_texture().get_image();image.save_png(output.path_join(name_+".png"));return image
func _pixel(image:Image,point:Vector3)->Color:
	var p:Vector2=camera.unproject_position(Temperature._world(point))
	return image.get_pixel(roundi(p.x),roundi(p.y))
func _distance(a:Color,b:Color)->float:return Vector3(a.r-b.r,a.g-b.g,a.b-b.b).length()
func _plain(color:Color)->StandardMaterial3D:
	var material:=StandardMaterial3D.new();material.shading_mode=BaseMaterial3D.SHADING_MODE_UNSHADED;material.albedo_color=color;material.cull_mode=BaseMaterial3D.CULL_DISABLED;return material
func _run()->void:
	DirAccess.make_dir_recursive_absolute(output)
	viewport=SubViewport.new();viewport.size=Vector2i(320,320);viewport.own_world_3d=true;viewport.render_target_update_mode=SubViewport.UPDATE_ALWAYS;root.add_child(viewport)
	camera=Camera3D.new();camera.projection=Camera3D.PROJECTION_ORTHOGONAL;camera.size=2.6;camera.near=.01;camera.far=20;viewport.add_child(camera);camera.make_current()
	var world:=WorldEnvironment.new();world.environment=Environment.new();world.environment.background_mode=Environment.BG_COLOR;world.environment.background_color=Color(.02,.02,.02);viewport.add_child(world)
	var checks:Dictionary={"actual_renderer":DisplayServer.get_name()!="headless"};var records:Array=[]
	for selected:int in 3:
		var field:=Field.new();field.dims=Vector3i(2,2,2);field.cs=1;field.origin=Vector3.ZERO
		field.temperature=PackedFloat32Array([20,45,20,45,32.5,20,45,32.5]);field.solid=PackedByteArray([0,0,1,0,0,0,0,0]);field.sha256="synthetic-render-probe"
		field.header={"inputSha256":"synthetic-input","hallId":"h","inputsJSON":JSON.stringify({"project":{"halls":[{"id":"h","width":2,"depth":2,"clearHeight":2}]},"options":{"includePlenum":false}})}
		var mode:String=["x","y","z"][selected];var across:Array=[0,1] if selected==2 else ([0,2] if selected==1 else [1,2])
		var section:=Temperature.new();viewport.add_child(section);section.configure(field);section.set_mode(mode);section.set_coordinate(.5);section.set_opacity(1)
		checks[mode+"_illumination_isolated"]=section.plane.layers==Analysis.LAYER and section.plane.gi_mode==GeometryInstance3D.GI_MODE_DISABLED and section.plane.cast_shadow==GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		var center:=Vector3.ONE;center[selected]=.5
		var normal:=Vector3.ZERO;normal[selected]=1;var up:=Vector3.ZERO;up[across[1]]=1
		camera.position=Temperature._world(center+normal*4);camera.look_at(Temperature._world(center),Temperature._world(up))
		var backing:=MeshInstance3D.new();backing.mesh=section.plane.mesh;backing.material_override=_plain(Color(.03,.25,.03));backing.position=-Temperature._world(normal)*.3;viewport.add_child(backing)
		var obstacle:=MeshInstance3D.new();var box:=BoxMesh.new();box.size=Vector3.ONE*.55;obstacle.mesh=box;obstacle.material_override=_plain(Color.WHITE)
		var blocked:=Vector3.ONE;blocked[selected]=.5;blocked[across[0]]=1.5;blocked[across[1]]=1.5;obstacle.position=Temperature._world(blocked+normal*.25);viewport.add_child(obstacle)
		section.hide();var baseline:Image=await _capture(mode+"-hidden");section.show();var full:Image=await _capture(mode+"-opaque")
		var pixels:Array=[]
		for row:int in 2:
			for column:int in 2:
				var point:=Vector3.ZERO;point[selected]=.5;point[across[0]]=column+.5;point[across[1]]=row+.5
				var cell:=Vector3i(point);var index:int=cell.x+2*(cell.y+2*cell.z)
				var actual:Color=_pixel(full,point);var original:Color=_pixel(baseline,point);var key:String=mode+"_%d_%d"%[column,row]
				if row==1 and column==1:checks[key+"_opaque_depth"]= _distance(actual,original)<.01
				elif field.solid[index]:checks[key+"_solid_hole"]= _distance(actual,original)<.01
				else:
					var expected_hue:float=Analysis.temperature_colour(field.temperature[index]).h
					var hue_delta:float=absf(actual.h-expected_hue);hue_delta=minf(hue_delta,1-hue_delta)
					checks[key+"_temperature_colour"]=hue_delta<.035 and actual.s>.35 and actual.v>.5
				pixels.append({"cell":index,"temperature_c":field.temperature[index],"solid":field.solid[index],"pixel":[actual.r,actual.g,actual.b]})
		section.set_opacity(.35);var blended:Image=await _capture(mode+"-blended")
		var free:=Vector3.ZERO;free[selected]=.5;free[across[0]]=.5;free[across[1]]=.5
		checks[mode+"_alpha_blends"]=_distance(_pixel(blended,free),_pixel(baseline,free))>.02 and _distance(_pixel(blended,free),_pixel(full,free))>.02
		backing.hide();obstacle.hide();section.set_opacity(1);camera.position=Temperature._world(center-normal*4);camera.look_at(Temperature._world(center),Temperature._world(up))
		var rear:Image=await _capture(mode+"-rear")
		var blue:Color=_pixel(rear,free);checks[mode+"_two_sided"]=absf(blue.h-.667)<.035 and blue.s>.35 and blue.v>.5
		records.append({"axis":mode,"pixels":pixels,"texture":section.record})
		section.free();backing.free();obstacle.free()
	var passed:bool=checks.values().all(func(value:bool)->bool:return value)
	var report:Dictionary={"passed":passed,"checks":checks,"records":records,"renderer":RenderingServer.get_current_rendering_method(),"adapter":RenderingServer.get_video_adapter_name()}
	var file:=FileAccess.open(output.path_join("temperature-render.json"),FileAccess.WRITE);file.store_string(JSON.stringify(report,"\t"));file.close();print(JSON.stringify(report));viewport.free()
	for i:int in 4:await process_frame
	quit(0 if passed else 1)
