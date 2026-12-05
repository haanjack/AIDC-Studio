extends SceneTree
const Viewer=preload("res://scripts/fidelity_viewer.gd")
const Infrastructure=preload("res://scripts/fidelity_infrastructure.gd")
const CoolingRoute=preload("res://scripts/fidelity_cooling_route.gd")
var output:String=""
var flow_media := false
func _initialize()->void:
	for arg:String in OS.get_cmdline_user_args():
		if arg.begins_with("--output="):output=arg.trim_prefix("--output=")
		if arg == "--flow-media": flow_media = true
	create_timer(150).timeout.connect(func():quit(2))
	call_deferred("_run")
func _frames(count:int)->void:
	for i:int in count:await RenderingServer.frame_post_draw
func _settle(viewer:Node3D)->void:
	await _frames(24)
	while viewer._reflections.busy():await _frames(1)
func _run()->void:
	DirAccess.make_dir_recursive_absolute(output)
	var viewer:=Viewer.new();root.add_child(viewer)
	while viewer.features.is_empty() or viewer._gi_preparing:await process_frame
	await _settle(viewer);viewer._navigation.enabled=false
	var record:Dictionary=viewer.manifest.get("infrastructure",{})
	var geometry:Dictionary=viewer._inspect(viewer.imported);var palette:Array=viewer.cable_materials.duplicate(true)
	var connections:Array=Infrastructure.grouped_items(record,"pipe").filter(func(i:Dictionary)->bool:return i.meta.get("kind")=="rack-handoff")
	var services:Array=Infrastructure.grouped_items(record,"service")
	var checks:Dictionary={"actual_renderer":DisplayServer.get_name()!="headless","record_valid":Infrastructure.valid(record),"logical_connections":connections.size()==record.rackConnections.size(),"service_volumes":not services.is_empty()}
	var branch_only := record.duplicate()
	branch_only.rackConnections = []
	branch_only.coolingUnits = []
	var branch_racks := Infrastructure.rack_cooling(branch_only)
	checks.branch_only_cooling = not branch_racks.is_empty() and branch_racks.size() == Infrastructure.rack_cooling(record).size()
	checks.branch_only_units = not Infrastructure.cooling_units(branch_only, branch_racks).is_empty()
	if not checks.values().all(func(v:bool)->bool:return v):print(JSON.stringify(checks));quit(1);return
	var source:String=viewer.manifest.scene.sha256
	var handoff:Dictionary=connections[0]
	var before:Vector3=viewer.camera.position
	viewer._locate_infrastructure(handoff);await _settle(viewer)
	checks.locate_camera=viewer.camera.position.distance_to(before)>.1 and not viewer._navigation.walking
	checks.outline=is_instance_valid(viewer._infrastructure_outline) and viewer._infrastructure_outline.mesh.get_surface_count()==1
	viewer.ui.hide();root.get_texture().get_image().save_png(output.path_join("selected-handoff.png"))
	var service:Dictionary=services.filter(func(i:Dictionary)->bool:return i.sourceId==handoff.meta.equipmentId)[0]
	viewer._locate_infrastructure(service);await _settle(viewer)
	checks.service_description=Infrastructure.describe(record,service).contains("not certified")
	root.get_texture().get_image().save_png(output.path_join("service-zone.png"))
	viewer._locate_infrastructure({});await _frames(2);checks.clear=not is_instance_valid(viewer._infrastructure_outline)
	var cooling_toggles: Array[Node] = viewer.ui.find_children("*", "CheckButton", true, false)
	var cooling_toggle: CheckButton
	for control: CheckButton in cooling_toggles:
		if control.text == "Rack cooling routes (plan)": cooling_toggle = control
	checks.cooling_control = is_instance_valid(cooling_toggle)
	if cooling_toggle:
		var cooling_panel := cooling_toggle.get_parent().get_child(cooling_toggle.get_index()+1)
		var menu: OptionButton = cooling_panel.get_child(0)
		var frame: Button = cooling_panel.get_child(1)
		var first_rack := 0
		for index: int in menu.item_count:
			if menu.get_item_text(index).begins_with("Rack · "):
				first_rack = index
				break
		menu.select(first_rack)
		frame.pressed.emit()
		await _settle(viewer)
		var cooling_camera: Transform3D = viewer.camera.transform
		root.get_texture().get_image().save_png(output.path_join("rack-cooling-before.png"))
		cooling_toggle.button_pressed = true
		await _settle(viewer)
		var supply: MeshInstance3D = viewer._cooling_overlay.get_node_or_null("Supply")
		var return_path: MeshInstance3D = viewer._cooling_overlay.get_node_or_null("Return")
		checks.cooling_circuits = supply != null and return_path != null
		if checks.cooling_circuits:
			checks.cooling_direction = _flow_direction(supply) == 1.0 and _flow_direction(return_path) == -1.0
			checks.cooling_chainage = _continuous_distance(supply) and _continuous_distance(return_path)
		checks.cooling_camera = viewer.camera.transform == cooling_camera
		var racks := Infrastructure.rack_cooling(record)
		var rack_ids := racks.keys()
		rack_ids.sort()
		var selected_id: String = rack_ids[0]
		var paths := CoolingRoute.complete(record, racks[selected_id])
		if paths.all(func(path: Dictionary) -> bool: return path.connection.has("manifoldPoints")):
			checks.complete_circuits = paths.size() == 2 and paths.all(func(path: Dictionary) -> bool:
				if not path.has("upstream"): return false
				var sections: Array = path.upstream
				return sections[-1].b.distance_to(CoolingRoute.point(path.branch.points[0])) < CoolingRoute.JOIN_M
			)
		if RenderingServer.get_current_rendering_method() == "forward_plus":
			checks.selected_rack_fades = not viewer._rack_cutaway._faded.is_empty() or not viewer._rack_cutaway._replaced.is_empty()
			checks.other_racks_stay_solid = viewer._rack_cutaway._faded.keys().all(func(part: MeshInstance3D) -> bool:
				return part.get_meta("equipmentId") == selected_id
			)
		root.get_texture().get_image().save_png(output.path_join("rack-cooling-selected.png"))
		if flow_media:
			for index: int in range(18):
				await create_timer(0.075).timeout
				await RenderingServer.frame_post_draw
				root.get_texture().get_image().save_png(output.path_join("flow-%02d.png" % index))
		if first_rack > 0:
			var previous := viewer._cooling_overlay
			menu.select(0)
			menu.item_selected.emit(0)
			await _frames(2)
			checks.cooling_replaced = not is_instance_valid(previous) and is_instance_valid(viewer._cooling_overlay)
			var unit: Dictionary = Infrastructure.cooling_units(record, racks)[0]
			checks.su_overlay = viewer._cooling_overlay.get_child_count() == 2
			if viewer._rack_cutaway:
				var faded := {}
				for part: MeshInstance3D in viewer._rack_cutaway._faded:
					faded[part.get_meta("equipmentId")] = true
				checks.su_fades_members = faded.keys().all(func(id: String) -> bool: return id in unit.rackIds)
				if viewer._rack_cutaway._replaced.is_empty(): checks.su_fades_members = checks.su_fades_members and faded.size() == unit.rackIds.size()
		cooling_toggle.button_pressed = false
		await _frames(2)
		checks.cooling_clear = not is_instance_valid(viewer._cooling_overlay)
		if viewer._rack_cutaway:
			checks.cutaway_restored = viewer._rack_cutaway._faded.is_empty() and viewer._rack_cutaway._replaced.is_empty()
	var reflection_enabled: bool = viewer.environment.ssr_enabled
	var indirect_enabled: bool = viewer.environment.ssil_enabled
	viewer._set_render_effect("ssr", "off")
	checks.reflections_isolated = not viewer.environment.ssr_enabled and viewer.environment.ssil_enabled == indirect_enabled
	viewer._set_render_effect("ssr", "auto")
	viewer._set_render_effect("ssil", "off")
	checks.indirect_isolated = not viewer.environment.ssil_enabled and viewer.environment.ssr_enabled == reflection_enabled
	checks.geometry=viewer._inspect(viewer.imported)==geometry;checks.palette=viewer.cable_materials==palette
	checks.source=viewer.manifest.scene.sha256==source;checks.no_solver=viewer._flow==null
	var passed:bool=checks.values().all(func(v:bool)->bool:return v)
	var file:=FileAccess.open(output.path_join("controls.json"),FileAccess.WRITE)
	file.store_string(JSON.stringify({"passed":passed,"checks":checks,"source_sha256":source,"selected":handoff.id,"service":service,"connection_count":connections.size(),"service_count":services.size()},"\t"));file.close()
	print(JSON.stringify({"passed":passed,"checks":checks}));viewer.free();await _frames(4);quit(0 if passed else 1)

func _flow_direction(node: MeshInstance3D) -> float:
	var material := node.mesh.surface_get_material(0) as ShaderMaterial
	return float(material.get_shader_parameter("flow_direction"))

func _continuous_distance(node: MeshInstance3D) -> bool:
	var uvs: PackedVector2Array = node.mesh.surface_get_arrays(0)[Mesh.ARRAY_TEX_UV]
	var distance := 0.0
	for uv: Vector2 in uvs:
		if uv.x < distance: return false
		distance = uv.x
	return uvs.size() > 1 and is_zero_approx(uvs[0].x) and distance > 0.0
