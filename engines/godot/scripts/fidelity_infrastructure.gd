extends RefCounted
## Read-only planning information. No installed connectivity or new solver inputs.
const KINDS=["tray","drop","busway","tapoff","pipe","fitting","service"]
const COOLANT_FLOW := preload("res://shaders/fidelity_coolant_flow.gdshader")
const COOLANT_OVERVIEW := preload("res://shaders/fidelity_coolant_overview.gdshader")
const CoolingRoute := preload("res://scripts/fidelity_cooling_route.gd")

static func _number(value:Variant)->bool:
	return (value is int or value is float) and is_finite(float(value))

static func _text(value:Variant)->bool:
	return value is String and not value.is_empty() and value.length()<=512

static func _point(value:Variant)->bool:
	if not value is Dictionary:return false
	for axis:String in ["x","y","z"]:
		if not _number(value.get(axis)) or absf(float(value[axis]))>1000000:return false
	return true

static func valid(record:Variant)->bool:
	if not record is Dictionary or record.get("schema")!="aidc.infrastructure-review/1" or not _text(record.get("hallId")):return false
	if record.get("units")!="m" or record.get("axes")!="hall-z-up" or record.get("basis")!="planning-primitives-not-installed-system":return false
	for key:String in ["items","pipeRuns","fittings"]:
		if not record.get(key) is Array or record[key].size()>10000:return false
	var ids:Dictionary={}
	for item:Variant in record.items:
		if not item is Dictionary or not _text(item.get("id")) or ids.has(item.id) or item.get("kind") not in KINDS or not _text(item.get("system")):return false
		ids[item.id]=true
		if not _point(item.get("a")) or not _point(item.get("b")) or not item.get("envelope") is Dictionary:return false
		if not _point(item.envelope.get("min")) or not _point(item.envelope.get("max")):return false
		for axis:String in ["x","y","z"]:
			if float(item.envelope.max[axis])<float(item.envelope.min[axis]):return false
		if not item.get("meta") is Dictionary or item.meta.size()>64:return false
		for key:Variant in item.meta:
			if not key is String or key.length()>128:return false
			var value:Variant=item.meta[key]
			if value is String:
				if value.length()>2048:return false
			elif not value is bool and not _number(value):return false
		for key:String in ["sourceId","tag","tier","rowId","podId"]:
			if item.has(key) and not _text(item[key]):return false
	ids.clear()
	for run:Variant in record.pipeRuns:
		if not run is Dictionary or not _text(run.get("id")) or ids.has(run.id):return false
		ids[run.id]=true
		if run.get("system") not in ["tcs-supply","tcs-return"] or run.get("kind") not in ["header","riser","branch","drop"]:return false
		if not run.get("points") is Array or run.points.size()<2 or run.points.size()>10000:return false
		for point:Variant in run.points:
			if not _point(point):return false
		if not _number(run.get("dnMM")) or float(run.dnMM)<=0:return false
		if run.has("flowLpm") and (not _number(run.flowLpm) or float(run.flowLpm)<0):return false
		if not run.get("cduIds") is Array or run.cduIds.size()>10000:return false
		for id:Variant in run.cduIds:
			if not _text(id):return false
		if run.has("medium") and (run.medium != "hose" or run.kind != "branch" or
			run.cduIds.size() != 1 or not _text(run.get("equipmentId"))): return false
		for key:String in ["loopId","rowId","podId","part"]:
			if run.has(key) and not _text(run[key]):return false
		if run.has("equipmentId") and not _text(run.equipmentId):return false
		ids[run.id]=run
	for fitting:Variant in record.fittings:
		if not fitting is Dictionary or not _text(fitting.get("id")) or not _point(fitting.get("at")):return false
		if fitting.get("kind") not in ["epiv","isolation-valve","strainer","qd-manifold","hose-coupling"]:return false
		if fitting.has("runId") and not ids.has(fitting.runId):return false
	if record.has("rackConnections"):
		if not record.rackConnections is Array or record.rackConnections.size()>10000:return false
		var connection_ids:Dictionary={}
		for c:Variant in record.rackConnections:
			if not c is Dictionary or not _text(c.get("id")) or connection_ids.has(c.id):return false
			connection_ids[c.id]=true
			if not _text(c.get("equipmentId")) or not ids.has(c.get("branchRunId","")):return false
			if c.get("circuit") not in ["supply","return"] or c.get("status")!="planned" or c.get("clearance")!="not-verified":return false
			if not _number(c.get("radiusM")) or float(c.radiusM)<=0 or float(c.radiusM)>.1:return false
			if not c.get("points") is Array or c.points.size()<2 or c.points.size()>4096:return false
			for p:Variant in c.points:
				if not _point(p):return false
			var branch:Dictionary=ids[c.branchRunId]
			if branch.kind!="branch" or branch.system!="tcs-"+c.circuit or c.get("basis")!="equipment-reference-and-circuit":return false
			if not record.fittings.any(func(f:Dictionary)->bool:return f.get("equipmentId")==c.equipmentId and f.get("runId")==c.branchRunId):return false
			var last:Dictionary=branch.points.back();var first:Dictionary=c.points[0]
			for axis:String in ["x","y","z"]:
				if absf(float(last[axis])-float(first[axis]))>.000001:return false
			if c.has("manifoldPoints"):
				if not c.manifoldPoints is Array or c.manifoldPoints.size() < 2 or c.manifoldPoints.size() > 64: return false
				for p: Variant in c.manifoldPoints:
					if not _point(p): return false
				if CoolingRoute.point(c.manifoldPoints[0]).distance_to(CoolingRoute.point(c.points.back())) > CoolingRoute.JOIN_M: return false
		if record.has("coolingUnits"):
			if not record.coolingUnits is Array or record.coolingUnits.size() > 10000: return false
			var assigned: Dictionary = {}
			var units: Dictionary = {}
			var racks := rack_cooling(record)
			for unit: Variant in record.coolingUnits:
				if not unit is Dictionary or not _text(unit.get("id")) or units.has(unit.id) or not _text(unit.get("label")): return false
				if not unit.get("rackIds") is Array or unit.rackIds.is_empty() or unit.rackIds.size() > racks.size(): return false
				units[unit.id] = true
				for rack_id: Variant in unit.rackIds:
					if not _text(rack_id) or not racks.has(rack_id) or assigned.has(rack_id): return false
					assigned[rack_id] = true
	return true

static func read(nodes:Array,hall_id:String="")->Dictionary:
	var record:Dictionary={}
	for node:Variant in nodes:
		if not node is Dictionary or not node.get("extras",{}) is Dictionary:continue
		var extras:Dictionary=node.get("extras",{})
		if not extras.has("aidcInfrastructure"):continue
		if not record.is_empty() or not valid(extras.aidcInfrastructure):return {"ok":false,"error":"Invalid infrastructure planning record"}
		record=extras.aidcInfrastructure
		if not hall_id.is_empty() and record.hallId!=hall_id:return {"ok":false,"error":"Infrastructure hall identity mismatch"}
	return {"ok":true,"record":record}

static func summary(record:Dictionary)->Dictionary:
	if record.is_empty():return {"available":false}
	var counts:Dictionary={}
	for kind:String in KINDS:counts[kind]=record.items.filter(func(item:Dictionary)->bool:return item.kind==kind).size()
	return {"available":true,"hallId":record.hallId,"segments":counts,"pipe_runs":record.pipeRuns.size(),"fittings":record.fittings.size(),"basis":record.basis}

static func grouped_items(record:Dictionary,kind:String)->Array:
	var items:Array=[];var groups:Dictionary={}
	for item:Dictionary in record.get("items",[]):
		if item.kind!=kind:continue
		if item.meta.get("kind")!="rack-handoff" or not item.has("sourceId"):
			items.append(item);continue
		var key:String=item.sourceId
		if not groups.has(key):
			var group:Dictionary=item.duplicate(true);group.id=key;group.meta.segmentCount=0;groups[key]=group;items.append(group)
		var target:Dictionary=groups[key];target.meta.segmentCount+=1;target.b=item.b.duplicate()
		for axis:String in ["x","y","z"]:
			target.envelope.min[axis]=minf(float(target.envelope.min[axis]),float(item.envelope.min[axis]))
			target.envelope.max[axis]=maxf(float(target.envelope.max[axis]),float(item.envelope.max[axis]))
	return items

static func rack_cooling(record: Dictionary) -> Dictionary:
	var runs: Dictionary = {}
	for run: Dictionary in record.get("pipeRuns", []):
		runs[run.id] = run
	var racks: Dictionary = {}
	for connection: Dictionary in record.get("rackConnections", []):
		var branch: Dictionary = runs[connection.branchRunId]
		if not racks.has(connection.equipmentId): racks[connection.equipmentId] = []
		racks[connection.equipmentId].append({"connection": connection, "branch": branch})
	# A branch can name its rack even when the asset has no manifold handoff.
	for run: Dictionary in runs.values():
		if run.get("kind") != "branch" or not _text(run.get("equipmentId")): continue
		var id: String = run.equipmentId
		if not racks.has(id): racks[id] = []
		if racks[id].any(func(path: Dictionary) -> bool: return path.branch.id == run.id): continue
		racks[id].append({"branch": run, "connection": {"equipmentId": id, "circuit": String(run.system).trim_prefix("tcs-"),
			"radiusM": float(run.dnMM) / 2000.0, "points": [run.points.back()]}})
	return racks

static func cooling_units(record: Dictionary, racks: Dictionary) -> Array:
	if not record.get("coolingUnits", []).is_empty(): return record.coolingUnits
	# Earlier exports carry the applied layout pod, even without explicit SU membership.
	var groups: Dictionary = {}
	var tag_pattern := RegEx.create_from_string("^(.*?)(?:SU|DU)([0-9]+)-")
	for id: String in racks:
		var branch: Dictionary = racks[id][0].branch
		var pod: String = branch.get("podId", "")
		var tag := tag_pattern.search(String(branch.id).get_slice(":", 1))
		if pod.is_empty() or tag == null: continue
		if not groups.has(pod):
			groups[pod] = {"label": tag.get_string(1) + "SU" + tag.get_string(2), "rackIds": []}
		groups[pod].rackIds.append(id)
	return groups.values()

static func add_cooling_controls(parent: VBoxContainer, record: Dictionary, show_paths: Callable, frame_paths: Callable) -> void:
	var racks := rack_cooling(record)
	if racks.is_empty() or not show_paths.is_valid() or not frame_paths.is_valid(): return
	var toggle := CheckButton.new()
	toggle.text = "Rack cooling paths"
	toggle.tooltip_text = "Review cooling paths for an entire scalable unit or a single rack."
	parent.add_child(toggle)
	var panel := VBoxContainer.new()
	panel.hide()
	parent.add_child(panel)
	var choices := OptionButton.new()
	choices.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	panel.add_child(choices)
	var frame := Button.new()
	frame.text = "Frame cooling selection"
	panel.add_child(frame)
	var ids := racks.keys()
	ids.sort()
	var scopes: Array = []
	for unit: Dictionary in cooling_units(record, racks):
		scopes.append(unit.rackIds)
		choices.add_item("SU · " + unit.label)
	for id: String in ids:
		var paths: Array = racks[id]
		var tag: String = str(paths[0].branch.id).get_slice(":", 1)
		scopes.append([id])
		choices.add_item("Rack · " + (tag if not tag.is_empty() else id))
	var detail := Label.new()
	detail.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	panel.add_child(detail)
	var current: Dictionary = {}
	var load_paths := func(index: int) -> Array:
		if current.get("index", -1) != index:
			current.index = index
			var result: Array = []
			for id: String in scopes[index]:
				result.append_array(CoolingRoute.complete(record, racks[id]))
			current.paths = result
		return current.paths
	var select_rack := func(index: int) -> void:
		var paths: Array = load_paths.call(index)
		var circuits: Array[String] = []
		for path: Dictionary in paths:
			if not circuits.has(path.connection.circuit): circuits.append(path.connection.circuit)
		var complete := paths.all(func(path: Dictionary) -> bool:
			return (path.has("upstream") or path.branch.get("medium") == "hose") and path.connection.has("manifoldPoints")
		)
		detail.text = "Planned path · CDU to lower rack manifold" if complete else "Partial cooling path · available planning geometry"
		detail.text += "\n%d rack(s) in view" % scopes[index].size()
		if circuits.has("supply"): detail.text += "\nBlue · Supply toward rack"
		if circuits.has("return"): detail.text += "\nOrange · Return away from rack"
		detail.text += "\nAnimation shows direction only."
		show_paths.call(paths)
	choices.item_selected.connect(select_rack)
	frame.pressed.connect(func() -> void: frame_paths.call(load_paths.call(choices.selected)))
	toggle.toggled.connect(func(enabled: bool) -> void:
		panel.visible = enabled
		if enabled: select_rack.call(choices.selected)
		else: show_paths.call([])
	)

static func cooling_overlay(paths: Array) -> Node3D:
	var overlay := Node3D.new()
	overlay.name = "RackCoolingOverlay"
	var racks: Dictionary = {}
	for path: Dictionary in paths: racks[path.connection.equipmentId] = true
	for circuit: String in ["supply", "return"]:
		var surface := SurfaceTool.new()
		surface.begin(Mesh.PRIMITIVE_TRIANGLES)
		var vertex_count := 0
		var drawn: Dictionary = {}
		for path: Dictionary in paths:
			if path.connection.circuit != circuit: continue
			vertex_count = _append_cooling_route(surface, path, vertex_count, drawn)
		if vertex_count == 0: continue
		var material := ShaderMaterial.new()
		material.shader = COOLANT_OVERVIEW if racks.size() > 1 else COOLANT_FLOW
		var color := Color("31cfff") if circuit == "supply" else Color("ff8f3c")
		material.set_shader_parameter("flow_color", color)
		material.set_shader_parameter("flow_direction", 1.0 if circuit == "supply" else -1.0)
		if racks.size() > 1: material.render_priority = 2
		surface.set_material(material)
		var node := MeshInstance3D.new()
		node.name = circuit.capitalize()
		node.mesh = surface.commit()
		node.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		node.gi_mode = GeometryInstance3D.GI_MODE_DISABLED
		overlay.add_child(node)
	return overlay

static func _append_section(points: PackedVector3Array, radii: PackedFloat32Array, source: Array, radius: float) -> void:
	for p: Dictionary in source:
		_append_point(points, radii, CoolingRoute.point(p), radius)

static func _append_point(points: PackedVector3Array, radii: PackedFloat32Array, p: Vector3, radius: float) -> void:
	if not points.is_empty() and points[-1].distance_squared_to(p) < 0.0000000001:
		radii[-1] = maxf(radii[-1], radius)
		return
	points.append(p)
	radii.append(radius)

static func _append_cooling_route(surface: SurfaceTool, path: Dictionary, start_index: int, drawn: Dictionary) -> int:
	const SIDES := 12
	var points := PackedVector3Array()
	var radii := PackedFloat32Array()
	for segment: Dictionary in path.get("upstream", []):
		_append_point(points, radii, segment.a, segment.radius)
		_append_point(points, radii, segment.b, segment.radius)
	var hose: bool = path.branch.get("medium") == "hose"
	var branch_radius := maxf(0.02, float(path.branch.dnMM) / 2000.0 + (0.0054 if hose else 0.008))
	_append_section(points, radii, path.branch.points, branch_radius)
	_append_section(points, radii, path.connection.points, float(path.connection.radiusM) + 0.004)
	_append_section(points, radii, path.connection.get("manifoldPoints", []), float(path.connection.radiusM) + 0.004)
	if points.size() < 2: return start_index
	var distance := 0.0
	var previous_tangent := Vector3.ZERO
	var radial := Vector3.ZERO
	for index: int in points.size():
		var incoming := Vector3.ZERO
		var draw_span := false
		if index > 0:
			var delta := points[index] - points[index - 1]
			distance += delta.length()
			incoming = delta.normalized()
			var span := [points[index - 1], points[index]]
			draw_span = not drawn.has(span)
			drawn[span] = true
			drawn[[span[1], span[0]]] = true
		var outgoing := (points[index + 1] - points[index]).normalized() if index + 1 < points.size() else incoming
		var tangent := (incoming + outgoing).normalized()
		if tangent.length_squared() < 0.5: tangent = outgoing
		if index > 0:
			radial = Quaternion(previous_tangent, tangent) * radial
		else:
			var reference := Vector3.UP if absf(tangent.dot(Vector3.UP)) < 0.95 else Vector3.RIGHT
			radial = tangent.cross(reference).normalized()
		var binormal := tangent.cross(radial).normalized()
		radial = binormal.cross(tangent).normalized()
		previous_tangent = tangent
		for side: int in SIDES:
			var angle := TAU * float(side) / SIDES
			var normal := radial * cos(angle) + binormal * sin(angle)
			surface.set_normal(normal)
			surface.set_uv(Vector2(distance, 0.0))
			surface.add_vertex(points[index] + normal * radii[index])
			if not draw_span: continue
			var current := start_index + index * SIDES
			var previous := current - SIDES
			var next := (side + 1) % SIDES
			for vertex: int in [previous + side, current + side, previous + next, previous + next, current + side, current + next]:
				surface.add_index(vertex)
	return start_index + points.size() * SIDES

static func describe(record:Dictionary,item:Dictionary)->String:
	var text:String="%s\n%s · %s"%[item.id,str(item.kind).capitalize(),item.system]
	var names:Dictionary={"tag":"Tag","sourceId":"Source element","tier":"Planning tier","rowId":"Row","podId":"Pod"}
	for key:String in names:
		if item.has(key):text+="\n%s: %s"%[names[key],item[key]]
	text+="\nPlan endpoints (m): (%.3f, %.3f) → (%.3f, %.3f)"%[float(item.a.x),float(item.a.y),float(item.b.x),float(item.b.y)]
	text+="\nCentreline height %.3f–%.3f m above FFL"%[minf(float(item.a.z),float(item.b.z)),maxf(float(item.a.z),float(item.b.z))]
	text+="\nEnvelope %.3f × %.3f × %.3f m"%[float(item.envelope.max.x)-float(item.envelope.min.x),float(item.envelope.max.y)-float(item.envelope.min.y),float(item.envelope.max.z)-float(item.envelope.min.z)]
	var meta:Dictionary=item.meta
	if _number(meta.get("dnMM")):text+="\nDesign size: DN %.0f mm (estimate)"%float(meta.dnMM)
	if _number(meta.get("flowLpm")):text+="\nDesign flow: %.1f L/min (estimate)"%float(meta.flowLpm)
	if _number(meta.get("odM")):text+="\nModelled outside diameter: %.3f m"%float(meta.odM)
	if _number(meta.get("ampacityA")):text+="\nPlanned ampacity: %.0f A (estimate)"%float(meta.ampacityA)
	var labels:Dictionary={"kind":"Function","part":"Section","runId":"Pipe run","source":"Basis","loopId":"Loop","side":"Power path","equipmentId":"Equipment","status":"Planning status","clearance":"Verification","blockedBy":"Obstructions","segmentCount":"Rendered segments"}
	for key:String in labels:
		if meta.has(key):text+="\n%s: %s"%[labels[key],str(meta[key]).replace("-"," ") if key=="kind" else str(meta[key])]
	var run_id:String=str(item.meta.get("runId",""))
	for run:Dictionary in record.pipeRuns:
		if run.id!=run_id:continue
		text+="\nCDU: %s"%", ".join(PackedStringArray(run.cduIds))
		if run.has("loopId"):text+="\nLoop: %s"%str(run.loopId)
		text+="\nPipe DN / flow are design estimates."
	if item.kind=="service":text+="\nCatalog planning space only. Door swings, part withdrawal and technician access are not certified."
	return text

static func add_controls(parent:VBoxContainer,record:Dictionary,focus:Callable=Callable())->void:
	var toggle:=CheckButton.new();toggle.text="Infrastructure details";parent.add_child(toggle)
	var panel:=VBoxContainer.new();panel.visible=false;parent.add_child(panel)
	toggle.toggled.connect(func(on:bool):panel.visible=on)
	var note:=Label.new();note.autowrap_mode=TextServer.AUTOWRAP_WORD_SMART;panel.add_child(note)
	if record.is_empty():
		note.text="No planning details in this snapshot. Reopen the hall from the app to transfer them.";return
	note.text="Planning records · pipe sizes/flows are estimates. Rack manifold handoffs and cable breakouts remain unverified."
	var kinds:=OptionButton.new();panel.add_child(kinds)
	for kind:String in KINDS:
		var count:int=record.items.filter(func(item:Dictionary)->bool:return item.kind==kind).size()
		kinds.add_item("%s · %d segments"%[kind.capitalize(),count])
	var choices:=OptionButton.new();choices.text_overrun_behavior=TextServer.OVERRUN_TRIM_ELLIPSIS;panel.add_child(choices)
	var find_button:=Button.new();find_button.text="Locate selected element";find_button.disabled=not focus.is_valid();panel.add_child(find_button)
	var clear_button:=Button.new();clear_button.text="Clear selected outline";clear_button.disabled=not focus.is_valid();panel.add_child(clear_button)
	var detail:=Label.new();detail.autowrap_mode=TextServer.AUTOWRAP_WORD_SMART;panel.add_child(detail)
	var selection:Dictionary={"items":[],"index":0}
	var choose:Callable=func(index:int):
		selection.index=index
		if index>=0 and index<selection.items.size():detail.text=describe(record,selection.items[index])
	find_button.pressed.connect(func():
		if focus.is_valid() and selection.index>=0 and selection.index<selection.items.size():focus.call(selection.items[selection.index]))
	clear_button.pressed.connect(func():
		if focus.is_valid():focus.call({}))
	toggle.toggled.connect(func(on:bool):
		if not on and focus.is_valid():focus.call({}))
	var filter:Callable=func(index:int):
		choices.clear();selection.items=grouped_items(record,KINDS[index])
		for item:Dictionary in selection.items:choices.add_item(item.id)
		choices.disabled=selection.items.is_empty();detail.text="No records in this hall."
		find_button.disabled=not focus.is_valid() or selection.items.is_empty()
		if not selection.items.is_empty():choices.select(0);choose.call(0)
	kinds.item_selected.connect(filter);choices.item_selected.connect(choose);filter.call(0)
