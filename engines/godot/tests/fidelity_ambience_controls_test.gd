extends SceneTree
## Actual native viewer, UI signals and its own audio bus. Run with --audio-driver Dummy.
const Viewer=preload("res://scripts/fidelity_viewer.gd")
var output:String=""
var capture:AudioEffectCapture
class InputGuard extends Node:
	func _input(_event:InputEvent)->void:get_viewport().set_input_as_handled()
func _initialize()->void:
	for arg:String in OS.get_cmdline_user_args():
		if arg.begins_with("--output="):output=arg.trim_prefix("--output=")
	call_deferred("_run")
func _frames(n:int)->void:
	for i:int in n:await RenderingServer.frame_post_draw
func _settle(viewer:Node3D)->void:
	await _frames(1)
	while viewer._gi_preparing or viewer._reflections.busy():await process_frame
	await _frames(32)
func _measure()->Dictionary:
	capture.clear_buffer();await create_timer(.25).timeout
	var data:PackedVector2Array=capture.get_buffer(capture.get_frames_available());var peak:float=0;var sum:float=0
	for value:Vector2 in data:peak=maxf(peak,maxf(absf(value.x),absf(value.y)));sum+=value.length_squared()
	return {"frames":data.size(),"peak":peak,"rms":sqrt(sum/maxi(1,data.size()*2))}
func _hashes(field:RefCounted)->Array:
	var hashes:Array=[]
	for bytes:PackedByteArray in [field.temperature.to_byte_array(),field.velocity.to_byte_array(),field.solid,field.faces[0],field.faces[1],field.faces[2]]:
		var hash:=HashingContext.new();hash.start(HashingContext.HASH_SHA256);hash.update(bytes);hashes.append(hash.finish().hex_encode())
	return hashes
func _run()->void:
	DirAccess.make_dir_recursive_absolute(output);var viewer:=Viewer.new();root.add_child(viewer)
	while viewer.features.is_empty() or viewer._gi_preparing:await process_frame
	root.add_child(InputGuard.new());viewer.ui.hide();viewer._navigation.enabled=false;await _settle(viewer)
	if viewer._flow:viewer._flow_pause.button_pressed=true
	var before:Dictionary=viewer._flow.summary() if viewer._flow else {};var hashes:Array=_hashes(viewer._flow.field) if viewer._flow else []
	var field_id:int=viewer._flow.get_instance_id() if viewer._flow else 0
	var geometry:Dictionary=viewer._inspect(viewer.imported);var camera:Dictionary=viewer._camera_record();var palette:Array=viewer.cable_materials.duplicate(true)
	var source_sha:String=viewer.manifest.scene.sha256
	var lights:Array=viewer._resolved_lights.duplicate(true);var gi:Dictionary=viewer._gi_record.duplicate(true);var captures:int=viewer._reflections.captures_started
	AudioServer.add_bus();var bus:int=AudioServer.bus_count-1;AudioServer.set_bus_name(bus,"AIDC viewer ambience QA");capture=AudioEffectCapture.new();capture.buffer_length=1;AudioServer.add_bus_effect(bus,capture)
	viewer._ambience.player.bus="AIDC viewer ambience QA"
	var checks:Dictionary={"actual_renderer":DisplayServer.get_name()!="headless","default_off":viewer._ambience_mode=="off" and not viewer._ambience.player.playing and viewer._ambience.summary().pcm_bytes==0,"focus_default_off":viewer.camera.attributes==null}
	var records:Dictionary={};records.off=await _measure();checks.default_silent=records.off.frames>0 and records.off.rms==0
	viewer._ambience_options.select(1);viewer._ambience_options.item_selected.emit(1);viewer._ambience_volume_control.value=75
	root.focus_entered.emit();await create_timer(.35).timeout;records.fans=await _measure()
	checks.ui_fans=viewer._ambience_mode=="fans" and viewer._ambience.mode=="fans" and viewer._ambience.player.playing and records.fans.rms>.0001
	checks.ui_volume=viewer._ambience.volume_percent==75 and viewer._ambience_volume==75
	root.focus_exited.emit();await create_timer(.3).timeout;records.unfocused=await _measure();checks.window_signal_pauses=viewer._ambience.player.stream_paused and records.unfocused.rms==0
	root.focus_entered.emit();await create_timer(.3).timeout;records.resumed=await _measure();checks.window_signal_resumes=not viewer._ambience.player.stream_paused and records.resumed.rms>.0001
	viewer._ambience_volume_control.value=0;await create_timer(.3).timeout;records.muted=await _measure();checks.ui_mute=viewer._ambience.player.stream_paused and records.muted.rms==0
	viewer._ambience_volume_control.value=25;await create_timer(.3).timeout;records.quiet=await _measure();checks.ui_unmute=not viewer._ambience.player.stream_paused and records.quiet.rms>.0001 and records.quiet.rms<records.fans.rms*.5
	viewer._ambience_options.select(2);viewer._ambience_options.item_selected.emit(2);await create_timer(.35).timeout;records.cooling=await _measure()
	checks.ui_cooling=viewer._ambience_mode=="cooling" and viewer._ambience._playing_mode=="cooling" and records.cooling.rms>.0001
	checks.visual_state_unchanged=viewer._inspect(viewer.imported)==geometry and viewer._camera_record()==camera and viewer._resolved_lights==lights and viewer._gi_record==gi and viewer._reflections.captures_started==captures and viewer.cable_materials==palette and viewer.camera.attributes==null
	var stream:AudioStream=viewer._ambience.player.stream;var generation:int=viewer._ambience._generation
	for quality:int in [1,0]:
		viewer._quality_options.select(quality);viewer._quality_options.item_selected.emit(quality);await _settle(viewer)
		checks["quality_%d_preserves_audio"%quality]=viewer._ambience.player.stream==stream and viewer._ambience._generation==generation and viewer._ambience_mode=="cooling" and viewer._ambience.volume_percent==25
	records.after_quality=await _measure();checks.audio_after_quality=records.after_quality.rms>.0001
	checks.summary_matches=viewer.features.ambience==viewer._ambience.summary() and viewer.features.ambience.provenance=="original-procedural-room-ambience/1" and not viewer.features.ambience.telemetry_driven and not viewer.features.ambience.spatial
	checks.geometry_and_palette_preserved=viewer._inspect(viewer.imported)==geometry and viewer._camera_record()==camera and viewer.cable_materials==palette
	var after:Dictionary={}
	if viewer._flow:
		after=viewer._flow.summary();checks.field_object=viewer._flow.get_instance_id()==field_id;checks.field_arrays=_hashes(viewer._flow.field)==hashes
		checks.field_preserved=after.paused and after.elapsed_seconds==before.elapsed_seconds and after.count==before.count and after.input_sha256==before.input_sha256 and after.field_sha256==before.field_sha256
		if after.has("diagnostic_readbacks"):checks.zero_readbacks=after.diagnostic_readbacks==0
	viewer._ambience_options.select(0);viewer._ambience_options.item_selected.emit(0);await create_timer(.3).timeout;records.stopped=await _measure();checks.ui_off=not viewer._ambience.player.playing and viewer._ambience.player.stream==null and records.stopped.rms==0
	checks.bounded_pcm=viewer._ambience.summary().cached_presets==2 and viewer._ambience.summary().pcm_bytes==705600
	# Retain the actual options in context, with playback already stopped.
	viewer.ui.show()
	for control:Node in viewer.ui.find_children("*","CheckButton",true,false):
		if control.text=="Room ambience":control.button_pressed=true
	await _frames(2);root.get_texture().get_image().save_png(output.path_join("native-ambience-controls.png"))
	var ambience_ref:WeakRef=weakref(viewer._ambience);var player_ref:WeakRef=weakref(viewer._ambience.player)
	viewer._ambience.set_mode("fans");viewer._ambience.set_mode("cooling");viewer.free();await create_timer(.3).timeout
	checks.close_during_fade=ambience_ref.get_ref()==null and player_ref.get_ref()==null
	AudioServer.remove_bus(bus)
	var passed:bool=checks.values().all(func(v:bool)->bool:return v)
	var report:Dictionary={"passed":passed,"checks":checks,"mixer":records,"source_sha256":source_sha,"geometry":geometry,"field_before":before,"field_after":after,"field_array_hashes":hashes,"renderer":RenderingServer.get_current_rendering_method(),"adapter":RenderingServer.get_video_adapter_name(),"audio_acceptance":"own Godot mixer bus with Dummy output"}
	var file:=FileAccess.open(output.path_join("ambience-controls.json"),FileAccess.WRITE);file.store_string(JSON.stringify(report,"\t"));file.close();print(JSON.stringify({"passed":passed,"checks":checks,"output":output}));quit(0 if passed else 1)
