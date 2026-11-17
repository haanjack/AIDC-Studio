extends RefCounted
## Read-only planning information. No installed connectivity or new solver inputs.
const KINDS=["tray","drop","busway","tapoff","pipe","fitting"]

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
		for key:String in ["loopId","rowId","podId","part"]:
			if run.has(key) and not _text(run[key]):return false
	for fitting:Variant in record.fittings:
		if not fitting is Dictionary or not _text(fitting.get("id")) or not _point(fitting.get("at")):return false
		if fitting.get("kind") not in ["epiv","isolation-valve","strainer","qd-manifold"]:return false
		if fitting.has("runId") and not ids.has(fitting.runId):return false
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
	var labels:Dictionary={"kind":"Function","part":"Section","runId":"Pipe run","source":"Basis","loopId":"Loop","side":"Power path"}
	for key:String in labels:
		if meta.has(key):text+="\n%s: %s"%[labels[key],str(meta[key]).replace("-"," ") if key=="kind" else str(meta[key])]
	var run_id:String=str(item.meta.get("runId",""))
	for run:Dictionary in record.pipeRuns:
		if run.id!=run_id:continue
		text+="\nCDU: %s"%", ".join(PackedStringArray(run.cduIds))
		if run.has("loopId"):text+="\nLoop: %s"%str(run.loopId)
		text+="\nPipe DN / flow are design estimates."
	return text

static func add_controls(parent:VBoxContainer,record:Dictionary)->void:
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
	var detail:=Label.new();detail.autowrap_mode=TextServer.AUTOWRAP_WORD_SMART;panel.add_child(detail)
	var selection:Dictionary={"items":[]}
	var choose:Callable=func(index:int):
		if index>=0 and index<selection.items.size():detail.text=describe(record,selection.items[index])
	var filter:Callable=func(index:int):
		choices.clear();selection.items=record.items.filter(func(item:Dictionary)->bool:return item.kind==KINDS[index])
		for item:Dictionary in selection.items:choices.add_item(item.id)
		choices.disabled=selection.items.is_empty();detail.text="No records in this hall."
		if not selection.items.is_empty():choices.select(0);choose.call(0)
	kinds.item_selected.connect(filter);choices.item_selected.connect(choose);filter.call(0)
