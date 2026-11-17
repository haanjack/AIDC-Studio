extends RefCounted
## Optional visual overrides. Imported materials, planning data and field arrays stay intact.
const LIGHT_COLORS={"warm":"#ffe5c2","neutral":"#ffffff","cool":"#d9e8ff"}
const FINISHES={"matte":0.9,"satin":0.55,"glossy":0.2}
const LIGHT_MODES=["original","warm","neutral","cool"]
const FLOOR_MODES=["original","matte","satin","glossy"]
var settings:Dictionary=defaults()
var _bindings:Array[Dictionary]=[]
var _clones:Dictionary={}
var _path:String=""
var _scope:String=""
var _load_status:String="default"
var _saved:bool=false
var controls:Dictionary={}
var _locked:bool=false

static func defaults()->Dictionary:
	return {"light_gain":1.0,"light_color":"original","floor_finish":"original","floor_color":"original"}

static func valid(value:Variant)->bool:
	if not value is Dictionary or value.size()!=4:return false
	var gain:Variant=value.get("light_gain")
	if (not gain is int and not gain is float) or not is_finite(float(gain)) or float(gain)<0.25 or float(gain)>8.0:return false
	if value.get("light_color") not in LIGHT_MODES or value.get("floor_finish") not in FLOOR_MODES:return false
	if value.get("floor_color")=="original":return true
	if not value.get("floor_color") is String:return false
	var hex:=RegEx.new();hex.compile("^#[0-9a-fA-F]{6}$");return hex.search(value.floor_color)!=null

static func is_floor(node:Node)->bool:
	var extras:Variant=node.get_meta("extras",{})
	return extras is Dictionary and extras.get("aidcSurface")=="floor" or str(node.name)=="epoxy-floor" or str(node.name).begins_with("hall-floor-")

func configure(root:Node3D,review:Dictionary,directory:String,read_saved:bool=true)->void:
	var project:Dictionary=review.get("project",{})
	_scope="project:%s/hall:%s"%[str(project.get("id","")),str(project.get("hallId",""))] if not project.is_empty() else "reference:%s"%str(review.get("referenceServer",{}).get("catalogId","generic"))
	_path=ProjectSettings.globalize_path(directory).path_join(_scope.sha256_text()+".json")
	settings=defaults()
	if read_saved and FileAccess.file_exists(_path):
		var json:=JSON.new();var parsed:Error=json.parse(FileAccess.get_file_as_string(_path))
		var data:Variant=json.data if parsed==OK else null
		if data is Dictionary and data.get("schema")=="aidc.room-appearance/1" and data.get("scope")==_scope and valid(data.get("settings")):
			settings=data.settings.duplicate(true);_load_status="saved";_saved=true
		else:_load_status="invalid-saved-settings"
	for candidate:Node in [root]+root.find_children("*","MeshInstance3D",true,false):
		if not candidate is MeshInstance3D or not is_floor(candidate):continue
		var node:=candidate as MeshInstance3D
		if not node.mesh:continue
		for surface:int in node.mesh.get_surface_count():
			var material:Material=node.get_active_material(surface)
			if material is BaseMaterial3D:_bindings.append({"node":node,"surface":surface,"original":material,"override":node.get_surface_override_material(surface)})
	apply_floor()

func light_color(source:String)->String:
	return source if settings.light_color=="original" else str(LIGHT_COLORS[settings.light_color])

func apply_floor()->void:
	var original:bool=settings.floor_finish=="original" and settings.floor_color=="original"
	for binding:Dictionary in _bindings:
		if not is_instance_valid(binding.node):continue
		if original:
			binding.node.set_surface_override_material(binding.surface,binding.override);continue
		var id:int=binding.original.get_instance_id()
		if not _clones.has(id):_clones[id]=binding.original.duplicate()
		var material:=_clones[id] as BaseMaterial3D
		material.albedo_color=binding.original.albedo_color if settings.floor_color=="original" else Color(settings.floor_color)
		material.roughness=float(binding.original.roughness) if settings.floor_finish=="original" else float(FINISHES[settings.floor_finish])
		binding.node.set_surface_override_material(binding.surface,material)

func set_settings(value:Dictionary)->bool:
	if not valid(value):return false
	settings=value.duplicate(true);_saved=false;_load_status="edited";apply_floor();sync_ui();return true

func gi_signature()->String:
	if _bindings.is_empty() or settings.floor_finish=="original" and settings.floor_color=="original":return ""
	return JSON.stringify([settings.floor_finish,settings.floor_color])

func save()->bool:
	var error:Error=DirAccess.make_dir_recursive_absolute(_path.get_base_dir())
	if error!=OK:return false
	var file:=FileAccess.open(_path+".tmp",FileAccess.WRITE)
	if not file:return false
	file.store_string(JSON.stringify({"schema":"aidc.room-appearance/1","scope":_scope,"settings":settings},"\t"));file.close()
	_saved=DirAccess.rename_absolute(_path+".tmp",_path)==OK;return _saved

func summary()->Dictionary:
	return {"settings":settings.duplicate(true),"floor_surfaces":_bindings.size(),"floor_override":not gi_signature().is_empty(),"load":_load_status,"saved":_saved,"scope":_scope,"calibration":"visual-only-not-photometric"}

func add_controls(parent:VBoxContainer,apply:Callable)->void:
	var toggle:=CheckButton.new();toggle.text="Room appearance";parent.add_child(toggle)
	var panel:=VBoxContainer.new();panel.visible=false;parent.add_child(panel);toggle.toggled.connect(func(on:bool):panel.visible=on)
	var note:=Label.new();note.text="Scene defaults are preserved. Apply a personal style or reset it. Visual settings do not change power or CFD.";note.autowrap_mode=TextServer.AUTOWRAP_WORD_SMART;panel.add_child(note)
	var row:=HBoxContainer.new();panel.add_child(row)
	var label:=Label.new();label.text="Light intensity ×";row.add_child(label)
	var gain:=SpinBox.new();gain.min_value=.25;gain.max_value=8;gain.step=.05;gain.size_flags_horizontal=Control.SIZE_EXPAND_FILL;row.add_child(gain)
	var tone:=OptionButton.new();panel.add_child(tone)
	for name_:String in ["Light colour · scene default","Light colour · warm white","Light colour · neutral white","Light colour · cool white"]:tone.add_item(name_)
	var finish:=OptionButton.new();panel.add_child(finish)
	for name_:String in ["Floor · scene default","Floor · matte","Floor · satin","Floor · glossy"]:finish.add_item(name_)
	var tint_row:=HBoxContainer.new();panel.add_child(tint_row)
	var custom:=CheckButton.new();custom.text="Custom floor tint";tint_row.add_child(custom)
	var tint:=ColorPickerButton.new();tint.edit_alpha=false;tint.custom_minimum_size=Vector2(54,28);tint_row.add_child(tint)
	var buttons:=HBoxContainer.new();panel.add_child(buttons)
	var confirm:=Button.new();confirm.text="Apply";buttons.add_child(confirm)
	var reset:=Button.new();reset.text="Reset to scene defaults";buttons.add_child(reset)
	var status:=Label.new();status.autowrap_mode=TextServer.AUTOWRAP_WORD_SMART;panel.add_child(status)
	controls={"toggle":toggle,"panel":panel,"gain":gain,"tone":tone,"finish":finish,"custom":custom,"tint":tint,"apply":confirm,"reset":reset,"status":status}
	custom.toggled.connect(func(_on:bool):set_locked(_locked))
	confirm.pressed.connect(func():apply.call({"light_gain":gain.value,"light_color":LIGHT_MODES[tone.selected],"floor_finish":FLOOR_MODES[finish.selected],"floor_color":"#"+tint.color.to_html(false) if custom.button_pressed else "original"}))
	reset.pressed.connect(func():apply.call(defaults()))
	sync_ui();set_locked(_locked)

func sync_ui()->void:
	if controls.is_empty():return
	controls.gain.set_value_no_signal(float(settings.light_gain));controls.tone.select(LIGHT_MODES.find(settings.light_color));controls.finish.select(FLOOR_MODES.find(settings.floor_finish))
	controls.custom.set_pressed_no_signal(settings.floor_color!="original");controls.tint.color=Color.WHITE if settings.floor_color=="original" else Color(settings.floor_color)
	controls.status.text="No tagged floor in this snapshot. Reopen the hall from the app for floor controls." if _bindings.is_empty() else ("Saved for this project and hall." if _saved else "Style is applied in this view.")
	if _load_status=="invalid-saved-settings":controls.status.text="Saved style was invalid; scene defaults were loaded."

func set_locked(value:bool)->void:
	_locked=value
	if controls.is_empty():return
	controls.gain.editable=not value;controls.tone.disabled=value;controls.apply.disabled=value;controls.reset.disabled=value
	controls.finish.disabled=value or _bindings.is_empty();controls.custom.disabled=value or _bindings.is_empty();controls.tint.disabled=value or _bindings.is_empty() or not controls.custom.button_pressed
