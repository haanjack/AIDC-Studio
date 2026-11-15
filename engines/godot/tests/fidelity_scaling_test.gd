extends SceneTree
const Viewer = preload("res://scripts/fidelity_viewer.gd")
const Antialiasing = preload("res://scripts/fidelity_antialiasing.gd")
var output: String = ""
var probe_aa: String = "off"

func _initialize() -> void:
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--output="): output = arg.trim_prefix("--output=")
		if arg.begins_with("--probe-aa="): probe_aa = arg.trim_prefix("--probe-aa=")
	call_deferred("_run")

func _run() -> void:
	# Read the 3D shader's VIEWPORT_SIZE through actual pixels, rather than trusting the
	# requested property. The final output remains 320×180 at every internal scale.
	root.size = Vector2i(320,180); root.content_scale_size = root.size
	var scene := Node3D.new(); root.add_child(scene)
	var camera := Camera3D.new(); scene.add_child(camera); camera.position.z = 3
	var mesh := MeshInstance3D.new(); var quad := QuadMesh.new(); quad.size = Vector2(2,2); mesh.mesh = quad; scene.add_child(mesh)
	var shader := Shader.new()
	shader.code = """shader_type spatial;
render_mode unshaded, fog_disabled, cull_disabled;
void vertex(){POSITION=vec4(VERTEX.xy,1.0,1.0);}
void fragment(){
vec3 code=vec3(VIEWPORT_SIZE/512.0,0.125);
ALBEDO=OUTPUT_IS_SRGB?code:mix(code/12.92,pow((code+vec3(0.055))/1.055,vec3(2.4)),step(vec3(0.04045),code));
}
"""
	var material := ShaderMaterial.new(); material.shader = shader; mesh.material_override = material
	var passed: bool = DisplayServer.get_name() != "headless"
	var probes: Array = []
	for scale_: float in [.5,.75,1.0,1.25]:
		root.scaling_3d_mode = Viewport.SCALING_3D_MODE_BILINEAR; root.scaling_3d_scale = scale_
		var aa:Dictionary=Antialiasing.apply(root,probe_aa,"high",RenderingServer.get_current_rendering_method())
		for frame:int in 32:await RenderingServer.frame_post_draw
		var image: Image = root.get_texture().get_image(); var pixel: Color = image.get_pixel(160,90)
		var decoded := Vector2(pixel.r,pixel.g)*512
		# Pixel encoding/readback is approximate; the observed reduction must still be real.
		passed = passed and image.get_size() == Vector2i(320,180) and absf(decoded.x-320*scale_)<12 and absf(decoded.y-180*scale_)<12
		probes.append({"scale":scale_,"output":[image.get_width(),image.get_height()],"shader_size_approx":[decoded.x,decoded.y],"aa":aa})
		image = null
	scene.free(); root.scaling_3d_scale = 1
	var viewer := Viewer.new(); root.add_child(viewer)
	while viewer._gi_preparing or viewer.features.is_empty(): await process_frame
	var original: Transform3D = viewer.camera.global_transform
	var geometry: Dictionary = viewer._inspect(viewer.imported)
	for index in [0,1,3,2]:
		viewer._scale_options.select(index); viewer._scale_options.item_selected.emit(index)
		await RenderingServer.frame_post_draw; await RenderingServer.frame_post_draw
		passed = passed and viewer._render_scale == [.5,.75,1.0,1.25][index] and viewer.camera.global_transform.is_equal_approx(original)
		passed = passed and viewer._inspect(viewer.imported) == geometry
	# Cursor input uses screen-relative motion; changing render resolution does not change pose.
	var report := {"test":"native-internal-resolution-and-UI-invariants","passed":passed,"renderer":RenderingServer.get_current_rendering_method(),"source_sha256":viewer.manifest.scene.sha256,"probes":probes,"camera_unchanged":viewer.camera.global_transform.is_equal_approx(original),"physical_mesh_instances":geometry.mesh_instances}
	DirAccess.make_dir_recursive_absolute(output)
	var file := FileAccess.open(output.path_join("scaling.json"),FileAccess.WRITE); file.store_string(JSON.stringify(report,"\t")); file.close(); print(JSON.stringify(report))
	viewer.queue_free(); await process_frame; quit(0 if passed else 1)
