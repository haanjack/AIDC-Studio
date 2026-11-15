extends SceneTree
## Offline native image metrics for same-pose 8/2/8 renders. No visual-parity claim from exit 0.
var paths:Dictionary={}
func _initialize()->void:
	for arg:String in OS.get_cmdline_user_args():
		for key:String in ["before","candidate","repeat","output"]:
			if arg.begins_with("--"+key+"="):paths[key]=arg.trim_prefix("--"+key+"=")
	call_deferred("_run")
func _recipe(path:String)->Dictionary:
	for name_:String in ["batching-views.json","walk-performance.json"]:
		if FileAccess.file_exists(path.path_join(name_)):return JSON.parse_string(FileAccess.get_file_as_string(path.path_join(name_)))
	return {}
func _shots(recipe:Dictionary)->Array:
	var result:Array=[]
	for record:Dictionary in recipe.records:
		if record.has("snapshots"):result.append_array(record.snapshots)
		else:result.append(record)
	return result
func _run()->void:
	if paths.size()!=4:push_error("Pass before/candidate/repeat/output directories");quit(2);return
	var a:Dictionary=_recipe(paths.before);var b:Dictionary=_recipe(paths.candidate);var c:Dictionary=_recipe(paths.repeat)
	if a.is_empty() or b.is_empty() or c.is_empty():push_error("Missing real capture recipes");quit(2);return
	var checks:Dictionary={"same_source":a.source_sha256==b.source_sha256 and a.source_sha256==c.source_sha256,"same_renderer":a.renderer==b.renderer and a.renderer==c.renderer}
	var black:=Image.create_empty(1,1,false,Image.FORMAT_RGBA8);black.fill(Color.BLACK)
	var lsb:Image=black.duplicate();lsb.fill(Color(1.0/255,1.0/255,1.0/255,1))
	var scale:float=black.compute_image_metrics(lsb,true).root_mean_squared
	var before:Array=_shots(a);var candidate:Array=_shots(b);var repeat:Array=_shots(c);var records:Array=[]
	checks.same_shot_count=before.size()==candidate.size() and before.size()==repeat.size() and before.size()>0
	if not checks.same_shot_count:push_error("Capture counts differ");quit(2);return
	for i:int in before.size():
		var shot:Dictionary=before[i];var id:String=shot.image
		checks[id+"_pose"]=shot.camera==candidate[i].camera and shot.camera==repeat[i].camera and id==candidate[i].image and id==repeat[i].image
		var first:Image=Image.load_from_file(str(paths.before).path_join(id));var next:Image=Image.load_from_file(str(paths.candidate).path_join(id));var last:Image=Image.load_from_file(str(paths.repeat).path_join(id))
		checks[id+"_size"]=first.get_size()==next.get_size() and first.get_size()==last.get_size() and first.get_width()>0
		var delta:Dictionary=first.compute_image_metrics(next,true);var noise:Dictionary=first.compute_image_metrics(last,true)
		var rms:float=delta.root_mean_squared/scale;var repeat_rms:float=noise.root_mean_squared/scale
		records.append({"image":id,"candidate_luma_rms_8bit":rms,"repeat_luma_rms_8bit":repeat_rms,"candidate_native":delta,"repeat_native":noise,"within_repeat_envelope":rms<=maxf(.5,repeat_rms*1.5+.25)})
	var complete:bool=checks.values().all(func(v:bool)->bool:return v)
	var report:Dictionary={"comparison_complete":complete,"checks":checks,"records":records,"source_sha256":a.source_sha256,"renderer":a.renderer,"one_lsb_native_rms":scale,"all_within_repeat_envelope":records.all(func(v:Dictionary)->bool:return v.within_repeat_envelope),"acceptance":"same-pose metrics plus actual visual inspection required; exit 0 proves comparison integrity, not photorealism"}
	DirAccess.make_dir_recursive_absolute(paths.output);var file:=FileAccess.open(str(paths.output).path_join("batching-pixels.json"),FileAccess.WRITE);file.store_string(JSON.stringify(report,"\t"));file.close();print(JSON.stringify(report));quit(0 if complete else 1)
