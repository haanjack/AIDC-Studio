extends SceneTree
const Viewer=preload("res://scripts/fidelity_viewer.gd")
const Appearance=preload("res://scripts/fidelity_appearance.gd")
const Infrastructure=preload("res://scripts/fidelity_infrastructure.gd")
var output:String=""
func _initialize()->void:
	for arg:String in OS.get_cmdline_user_args():
		if arg.begins_with("--output="):output=arg.trim_prefix("--output=")
	call_deferred("_run")
func _frames(count:int)->void:
	for i:int in count:await RenderingServer.frame_post_draw
func _settled(viewer:Node3D)->void:
	while viewer.features.is_empty() or viewer._gi_preparing:await process_frame
	await _frames(3)
	while viewer._reflections.busy():await _frames(1)
func _materials(viewer:Node3D)->Dictionary:
	var result:Dictionary={}
	for node:Node in viewer.imported.find_children("*","GeometryInstance3D",true,false):
		if Appearance.is_floor(node):continue
		var mesh:Mesh=node.mesh if node is MeshInstance3D else node.multimesh.mesh
		for surface:int in mesh.get_surface_count():
			var material:Material=node.get_active_material(surface) if node is MeshInstance3D else (node.material_override if node.material_override else mesh.surface_get_material(surface))
			if material is BaseMaterial3D:result[str(material.get_instance_id())]=[material.albedo_color,material.roughness,material.metallic,material.emission,material.albedo_texture,material.normal_texture,material.roughness_texture]
	return result
func _lights_match(viewer:Node3D,gain:float,tone:String)->bool:
	for i:int in viewer._light_nodes.size():
		var light:Light3D=viewer._light_nodes[i];var spec:Dictionary=viewer._light_specs[i]
		var area:bool=viewer._resolved_lights[i].type=="area"
		var energy:float=float(spec.get("areaEnergy",spec.energy) if area else spec.energy)*gain
		var color_:Color=Color(spec.color if tone=="original" else Appearance.LIGHT_COLORS[tone])
		if not is_equal_approx(light.light_energy,energy) or not light.light_color.is_equal_approx(color_):return false
	return true
func _run()->void:
	DirAccess.make_dir_recursive_absolute(output);var viewer:=Viewer.new();root.add_child(viewer);await _settled(viewer)
	viewer._navigation.enabled=false
	var style:RefCounted=viewer._appearance;var controls:Dictionary=style.controls;var geometry:Dictionary=viewer._inspect(viewer.imported);var pose:Dictionary=viewer._camera_record();var palette:Array=viewer.cable_materials.duplicate(true);var materials:Dictionary=_materials(viewer)
	var checks:Dictionary={"actual_renderer":DisplayServer.get_name()!="headless","default_values":style.settings==Appearance.defaults(),"source_floor_found":style.summary().floor_surfaces>0,"original_lights":_lights_match(viewer,1.0,"original"),"no_default_floor_override":not style.summary().floor_override}
	viewer.ui.hide();await _frames(24);root.get_texture().get_image().save_png(output.path_join("normal-default.png"));viewer.ui.show()
	controls.toggle.button_pressed=true
	controls.gain.value=1.6;controls.tone.select(1);controls.finish.select(3);controls.custom.button_pressed=true;controls.tint.color=Color("#c9b8a5")
	checks.staged_only=style.settings==Appearance.defaults() and _lights_match(viewer,1.0,"original")
	controls.apply.pressed.emit();await _settled(viewer)
	var custom:Dictionary={"light_gain":1.6,"light_color":"warm","floor_finish":"glossy","floor_color":"#c9b8a5"}
	checks.applied=style.settings==custom and _lights_match(viewer,1.6,"warm") and style.summary().floor_override
	checks.saved=style.summary().saved and JSON.parse_string(FileAccess.get_file_as_string(style._path)).settings==custom
	checks.other_materials_unchanged=_materials(viewer)==materials
	checks.custom_gi_key=not style.gi_signature().is_empty()
	viewer.ui.hide();await _frames(24);root.get_texture().get_image().save_png(output.path_join("normal-custom.png"));viewer.ui.show()
	viewer._quality_options.select(1);viewer._quality_options.item_selected.emit(1);await _settled(viewer)
	checks.profile_retention=style.settings==custom and _lights_match(viewer,1.6,"warm") and controls.gain.value==1.6
	controls.reset.pressed.emit();await _settled(viewer)
	checks.restored=style.settings==Appearance.defaults() and not style.summary().floor_override and style.gi_signature().is_empty() and _lights_match(viewer,1.0,"original")
	checks.restored_materials=_materials(viewer)==materials
	var after:Dictionary=viewer._inspect(viewer.imported)
	checks.geometry=after.triangles==geometry.triangles and after.mesh_instances==geometry.mesh_instances and after.multimesh_batches==geometry.multimesh_batches
	checks.camera_palette=viewer._camera_record()==pose and viewer.cable_materials==palette
	checks.no_cfd_solve=viewer._flow==null
	# Verify the actual information picker against the independently transferred record.
	var record:Dictionary=viewer.manifest.get("infrastructure",{})
	checks.infrastructure=Infrastructure.valid(record)
	var picker_verified:bool=false
	for node:Node in viewer.ui.find_children("*","CheckButton",true,false):
		if node.text!="Infrastructure details":continue
		node.button_pressed=true
		var panel:VBoxContainer=node.get_parent().get_child(node.get_index()+1)
		var kinds:OptionButton=panel.get_child(1);var items:OptionButton=panel.get_child(2);var label:Label=panel.get_child(3)
		kinds.select(4);kinds.item_selected.emit(4)
		picker_verified=items.item_count==int(viewer.features.infrastructure.segments.pipe) and label.text.contains("Design size: DN") and label.text.contains("L/min") and label.text.contains("CDU:")
		break
	checks.infrastructure_picker=picker_verified
	controls.toggle.button_pressed=false;await _frames(3);root.get_texture().get_image().save_png(output.path_join("infrastructure-controls.png"))
	for node:Node in viewer.ui.find_children("*","CheckButton",true,false):
		if node.text=="Infrastructure details":node.button_pressed=false
	controls.toggle.button_pressed=true;await _frames(3);root.get_texture().get_image().save_png(output.path_join("appearance-controls.png"))
	viewer._capture_path=output.path_join("capture-locked.png");await viewer._set_profile(viewer.profile)
	checks.capture_lock=controls.apply.disabled and controls.reset.disabled and not controls.gain.editable
	await viewer._request_room_appearance(custom);checks.capture_guard=style.settings==Appearance.defaults()
	var passed:bool=checks.values().all(func(value:bool)->bool:return value)
	var report:Dictionary={"passed":passed,"checks":checks,"source_sha256":viewer.manifest.scene.sha256,"adapter":RenderingServer.get_video_adapter_name(),"renderer":RenderingServer.get_current_rendering_method(),"geometry":geometry,"appearance":style.summary(),"infrastructure":viewer.features.infrastructure,"features":viewer.features,"camera":pose,"field_loaded":viewer._flow!=null,"scope":"Actual optional light/floor controls, reset, save, profile retention and information picker. No CFD solve, new performance or installed-network acceptance."}
	var file:=FileAccess.open(output.path_join("appearance-controls.json"),FileAccess.WRITE);file.store_string(JSON.stringify(report,"\t"));file.close();print(JSON.stringify({"passed":passed,"checks":checks.size(),"failed":checks.keys().filter(func(k:String)->bool:return not checks[k])}));viewer.free();await _frames(4);quit(0 if passed else 1)
