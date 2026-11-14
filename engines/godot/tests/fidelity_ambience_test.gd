extends SceneTree
const Ambience=preload("res://scripts/fidelity_ambience.gd")
var output:String=""
var capture:AudioEffectCapture
func _initialize()->void:
	for arg:String in OS.get_cmdline_user_args():
		if arg.begins_with("--output="):output=arg.trim_prefix("--output=")
	call_deferred("_run")
func _pause(seconds:float)->void:await create_timer(seconds).timeout
func _measure()->Dictionary:
	capture.clear_buffer();await _pause(.25);var data:PackedVector2Array=capture.get_buffer(capture.get_frames_available());var peak:float=0;var sum:float=0
	for value:Vector2 in data:peak=maxf(peak,maxf(absf(value.x),absf(value.y)));sum+=value.length_squared()
	return {"frames":data.size(),"peak":peak,"rms":sqrt(sum/maxi(1,data.size()*2))}
func _source(record:Dictionary)->Dictionary:
	var bytes:PackedByteArray=record.stream.data;var peak:float=0;var sum:float=0;var crossings:int=0;var previous:float=0
	for i:int in Ambience.FRAMES:
		var v:float=float(bytes.decode_s16(i*4))/32767;peak=maxf(peak,absf(v));sum+=v*v
		if i>0 and (v<0)!=(previous<0):crossings+=1
		previous=v
	return {"peak":peak,"rms":sqrt(sum/Ambience.FRAMES),"crossings":crossings,"seam_exact":bytes.decode_s16((Ambience.FRAMES-1)*4)==bytes.decode_s16((Ambience.OVERLAP-1)*4) and bytes.decode_s16((Ambience.FRAMES-1)*4+2)==bytes.decode_s16((Ambience.OVERLAP-1)*4+2)}
func _run()->void:
	DirAccess.make_dir_recursive_absolute(output);AudioServer.add_bus();var bus:int=AudioServer.bus_count-1;AudioServer.set_bus_name(bus,"AIDC ambience QA");capture=AudioEffectCapture.new();capture.buffer_length=1;AudioServer.add_bus_effect(bus,capture)
	var ambience:=Ambience.new();ambience.follow_window_focus=false;root.add_child(ambience);ambience.player.bus="AIDC ambience QA"
	var checks:Dictionary={"default_off":ambience.mode=="off" and not ambience.player.playing and ambience.summary().cached_presets==0};var records:Dictionary={}
	records.off=await _measure();checks.default_silent=records.off.frames>0 and records.off.rms==0
	ambience.set_volume(40);ambience.set_mode("fans");await _pause(.35);records.fans40=await _measure()
	checks.actual_mixer_output=records.fans40.frames>0 and records.fans40.rms>.0001 and records.fans40.peak<.25
	var fan:Dictionary=ambience._cache.fans;var fan_source:Dictionary=_source(fan);fan.stream.save_to_wav(output.path_join("fans.wav"))
	var repeat:Dictionary=Ambience.synthesize("fans");checks.deterministic_pcm=repeat.record.pcm_sha256==fan.record.pcm_sha256
	ambience.set_volume(100);await _pause(.15);records.fans100=await _measure();checks.volume_gain=records.fans100.rms>records.fans40.rms*2 and records.fans100.rms<records.fans40.rms*3
	ambience.set_volume(0);await _pause(.3);records.muted=await _measure();checks.zero_volume_silent=ambience.player.stream_paused and records.muted.rms==0
	ambience.set_mode("fans");await _pause(.15);checks.same_muted_preset_stays_silent=ambience.player.stream_paused
	ambience.set_volume(80);await _pause(.3);records.unmuted=await _measure();checks.volume_resumes_paused_stream=not ambience.player.stream_paused and records.unmuted.rms>.0001
	ambience._focus_changed(false);await _pause(.15);records.unfocused=await _measure();checks.focus_pauses=ambience.player.stream_paused and records.unfocused.rms==0
	ambience._focus_changed(true);await _pause(.2);records.resumed=await _measure();checks.focus_resumes=not ambience.player.stream_paused and records.resumed.rms>.0001
	ambience.set_mode("cooling");await _pause(.35);records.cooling=await _measure();var cooling:Dictionary=ambience._cache.cooling;var cooling_source:Dictionary=_source(cooling);cooling.stream.save_to_wav(output.path_join("cooling.wav"))
	checks.presets_differ=fan.record.pcm_sha256!=cooling.record.pcm_sha256 and fan_source.crossings>cooling_source.crossings*1.3 and records.cooling.rms>.0001
	checks.bounded_pcm=ambience.summary().cached_presets==2 and ambience.summary().pcm_bytes==Ambience.FRAMES*2*2*2 and fan_source.peak<=.751 and cooling_source.peak<=.751
	checks.loop_seam=fan_source.seam_exact and cooling_source.seam_exact
	checks.loop_bounds=cooling.stream.loop_mode==AudioStreamWAV.LOOP_FORWARD and cooling.stream.loop_begin==Ambience.OVERLAP and cooling.stream.loop_end==Ambience.FRAMES
	await _pause(4.1);records.looped=await _measure();checks.actual_repeat=ambience.player.playing and ambience.player.get_playback_position()<4 and records.looped.rms>.0001
	ambience.set_mode("fans");ambience.set_mode("off");ambience.set_mode("cooling");ambience.set_mode("fans");await _pause(.35)
	checks.rapid_switch=ambience._playing_mode=="fans" and ambience.player.stream==fan.stream and ambience.summary().cached_presets==2
	ambience.set_mode("off");await _pause(.2);records.stopped=await _measure();checks.off_stops=not ambience.player.playing and ambience.player.stream==null and records.stopped.rms==0
	var player:WeakRef=weakref(ambience.player);ambience.set_mode("cooling");ambience.set_mode("fans");ambience.free();await _pause(.2);checks.close_during_fade=player.get_ref()==null
	AudioServer.remove_bus(bus)
	var passed:bool=checks.values().all(func(v:bool)->bool:return v)
	var report:Dictionary={"passed":passed,"checks":checks,"mixer":records,"fan_source":fan_source,"cooling_source":cooling_source,"source_records":[fan.record,cooling.record],"audio_acceptance":"actual Godot mixer with Dummy output; no microphone or speaker recording"}
	var file:=FileAccess.open(output.path_join("ambience.json"),FileAccess.WRITE);file.store_string(JSON.stringify(report,"\t"));file.close();print(JSON.stringify(report));quit(0 if passed else 1)
