extends SceneTree
const Field=preload("res://scripts/fidelity_field.gd")
const Temperature=preload("res://scripts/fidelity_temperature.gd")
func _initialize()->void:call_deferred("_run")
func _run()->void:
	var field:=Field.new();field.dims=Vector3i(3,2,2);field.cs=.5;field.origin=Vector3(10,20,1)
	field.temperature=PackedFloat32Array([20,21,22,23,24,25,26,27,28,29,30,31]);field.solid=PackedByteArray([0,0,0,0,0,0,0,1,0,0,0,0])
	field.sha256="synthetic-field";field.header={"inputSha256":"synthetic-input","hallId":"h","inputsJSON":JSON.stringify({"project":{"halls":[{"id":"h","width":12,"depth":22,"clearHeight":1.9,"ceilingPlenumHeight":.3}]},"options":{"includePlenum":false}})}
	var source:PackedByteArray=field.temperature.to_byte_array();source.append_array(field.solid)
	var section:=Temperature.new();root.add_child(section);section.configure(field)
	var checks:Dictionary={"hidden_default":not section.visible and section.mode=="hidden","declared_height_crop":is_equal_approx(section.bounds.end.z,1.9),"origin_preserved":section.bounds.position==field.origin}
	var expected:Array=[PackedFloat32Array([26,27,28,29,30,31]),PackedFloat32Array([23,24,25,29,30,31]),PackedFloat32Array([21,24,27,30])]
	for choice:int in 3:
		var axis:int=2-choice
		var image:Image=section.cell_image(axis,1);var values:=PackedFloat32Array()
		for row:int in image.get_height():
			for column:int in image.get_width():values.append(image.get_pixel(column,row).r)
		checks["axis_%d_exact_values"%axis]=values==expected[choice]
	checks.solid_mask=section.cell_image(2,1).get_pixel(1,0).g==0 and section.cell_image(2,1).get_pixel(2,0).g==1
	section.set_mode("z");section.set_coordinate(1.73)
	checks.actual_height=section.plane.mesh.surface_get_arrays(0)[Mesh.ARRAY_VERTEX][0].is_equal_approx(Vector3(10,1.73,-20))
	checks.containing_cell=section.cell==1 and section.record.cell_center_m==1.75
	var texture_id:int=section.texture.get_instance_id();var digest:String=section.record.texture_sha256
	section.set_coordinate(1.79);checks.same_cell_texture_reused=section.texture.get_instance_id()==texture_id and section.record.texture_sha256==digest
	section.set_mode("y");section.set_coordinate(20.7)
	var arrays:Array=section.plane.mesh.surface_get_arrays(0)
	checks.crop_does_not_compress_cells=is_equal_approx(arrays[Mesh.ARRAY_VERTEX][3].y,1.9) and is_equal_approx(arrays[Mesh.ARRAY_TEX_UV][3].y,.9)
	section.set_coordinate(1000);checks.position_bounded=section.positions.y<section.bounds.end.y and section.cell==1
	section.set_opacity(.65);checks.opacity=section.material.get_shader_parameter("opacity")==.65
	section.set_stale(true);section.set_mode("x");checks.stale_cannot_reveal=not section.visible and section.summary().stale
	section.set_stale(false);checks.fresh_visible=section.visible
	var after:PackedByteArray=field.temperature.to_byte_array();after.append_array(field.solid)
	checks.source_arrays_unchanged=after==source
	var passed:bool=checks.values().all(func(value:bool)->bool:return value)
	section.free();print(JSON.stringify({"passed":passed,"checks":checks}));quit(0 if passed else 1)
