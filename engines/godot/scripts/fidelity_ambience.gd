extends Node
## Original illustrative room audio. No microphone, recording, external sample or live telemetry input.
const SAMPLE_RATE: int = 22050
const FRAMES: int = SAMPLE_RATE*4
const OVERLAP: int = 2048
var mode: String = "off"
var volume_percent: float = 35.0
var follow_window_focus: bool = true
var player := AudioStreamPlayer.new()
var _cache: Dictionary = {}
var _playing_mode: String = "off"
var _generation: int = 0
var _fade: Tween
var _focused: bool = true

func _ready() -> void:
	add_child(player); player.volume_linear = 0; player.autoplay = false
	if follow_window_focus:
		get_window().focus_exited.connect(_focus_changed.bind(false))
		get_window().focus_entered.connect(_focus_changed.bind(true))
		_focus_changed(get_window().has_focus())

func _focus_changed(value: bool) -> void:
	_focused = value; player.stream_paused = not value or mode == "off" or volume_percent == 0
	if value and player.playing and mode == _playing_mode and mode != "off":
		player.volume_linear = 0; set_volume(volume_percent)

func _cancel_fade() -> void:
	if _fade and _fade.is_valid(): _fade.kill()

func _target_gain() -> float:
	return .25*volume_percent/100.0

func set_volume(value: float) -> void:
	volume_percent = clampf(value,0,100)
	if player.stream != null and mode != "off" and mode == _playing_mode:
		player.stream_paused = not _focused
		_cancel_fade(); _fade = create_tween(); _fade.tween_property(player,"volume_linear",_target_gain(),.08)
		_fade.tween_callback(func():
			if volume_percent == 0: player.stream_paused = true)

func set_mode(value: String) -> void:
	mode = value; _generation += 1; var generation: int = _generation; _cancel_fade()
	if mode != "off" and not _cache.has(mode): _cache[mode] = synthesize(mode)
	if mode == _playing_mode and player.stream != null:
		set_volume(volume_percent); return
	if player.playing:
		_fade = create_tween(); _fade.tween_property(player,"volume_linear",0.0,.06)
		_fade.tween_callback(func():
			if generation == _generation: _start_requested())
	else: _start_requested()

func _start_requested() -> void:
	player.stop(); player.stream = null; _playing_mode = "off"
	if mode == "off": return
	player.stream = _cache[mode].stream; player.volume_linear = 0; _playing_mode = mode
	player.play(float(OVERLAP)/SAMPLE_RATE); player.stream_paused = not _focused or volume_percent == 0
	_fade = create_tween(); _fade.tween_property(player,"volume_linear",_target_gain(),.15)

func _exit_tree() -> void:
	_generation += 1; _cancel_fade(); player.stop(); player.stream = null; _cache.clear()

func summary() -> Dictionary:
	var bytes: int = 0
	for item: Dictionary in _cache.values(): bytes += int(item.record.pcm_bytes)
	return {"requested":mode,"playing_mode":_playing_mode,"playing":player.playing,"paused_for_focus":not _focused,"muted":volume_percent==0,"volume_percent":volume_percent,"cached_presets":_cache.size(),"pcm_bytes":bytes,"provenance":"original-procedural-room-ambience/1","spatial":false,"telemetry_driven":false}

static func synthesize(preset: String) -> Dictionary:
	assert(preset in ["fans","cooling"],"Unknown ambience preset")
	var started: int = Time.get_ticks_usec(); var samples := PackedFloat32Array(); samples.resize(FRAMES*2)
	for channel: int in 2:
		var rng := RandomNumberGenerator.new(); rng.seed = (819241 if preset == "fans" else 769053)+channel*117
		var low: float = 0; var mid: float = 0
		for index: int in range(-512,FRAMES):
			var noise: float = rng.randf_range(-1,1); low += .02*(noise-low); mid += .35*(noise-mid)
			if index < 0: continue
			var t: float = float(index)/SAMPLE_RATE; var phase: float = channel*.7
			var value: float
			if preset == "fans":
				value = .38*((noise-mid)+(mid-low)*.6)+sin(TAU*105*t+phase)*.04+sin(TAU*210*t+phase)*.025+sin(TAU*420*t+phase)*.015
				value *= .94+.06*sin(TAU*.5*t)
			else:
				value = .55*(mid-low)+.3*low+.08*(noise-mid)+sin(TAU*85*t+phase)*.035+sin(TAU*125*t+phase)*.04+sin(TAU*250*t+phase)*.012
			samples[index*2+channel] = value
	# Overlap the tail with the pre-loop prefix; the end now continues naturally at OVERLAP.
	for i: int in OVERLAP:
		var fraction: float = float(i)/(OVERLAP-1)
		for channel: int in 2:
			samples[(FRAMES-OVERLAP+i)*2+channel] = samples[(FRAMES-OVERLAP+i)*2+channel]*cos(fraction*PI/2)+samples[i*2+channel]*sin(fraction*PI/2)
	var peak: float = 0
	for sample: float in samples: peak = maxf(peak,absf(sample))
	var gain: float = .75/maxf(peak,.000001); var bytes := PackedByteArray(); bytes.resize(samples.size()*2); var square_sum: float = 0
	for i: int in samples.size():
		var sample: float = samples[i]*gain; bytes.encode_s16(i*2,roundi(sample*32767)); square_sum += sample*sample
	var stream := AudioStreamWAV.new(); stream.format = AudioStreamWAV.FORMAT_16_BITS; stream.mix_rate = SAMPLE_RATE; stream.stereo = true
	stream.data = bytes; stream.loop_mode = AudioStreamWAV.LOOP_FORWARD; stream.loop_begin = OVERLAP; stream.loop_end = FRAMES
	var digest := HashingContext.new(); digest.start(HashingContext.HASH_SHA256); digest.update(bytes)
	return {"stream":stream,"record":{"preset":preset,"schema":"aidc.ambience/1","pcm_sha256":digest.finish().hex_encode(),"pcm_bytes":bytes.size(),"sample_rate":SAMPLE_RATE,"frames":FRAMES,"loop_begin":OVERLAP,"loop_end":FRAMES,"peak":.75,"rms":sqrt(square_sum/samples.size()),"prepare_ms":float(Time.get_ticks_usec()-started)/1000.0,"provenance":"original-procedural-room-ambience/1"}}
