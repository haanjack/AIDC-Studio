extends SceneTree
const Infrastructure=preload("res://scripts/fidelity_infrastructure.gd")
func _initialize()->void:
	var path:String=""
	for arg:String in OS.get_cmdline_user_args():
		if arg.begins_with("--record="):path=arg.trim_prefix("--record=")
	var record:Dictionary=JSON.parse_string(FileAccess.get_file_as_string(path))
	var checks:Dictionary={"valid":Infrastructure.valid(record),"legacy":Infrastructure.read([]).record.is_empty(),"hall":not Infrastructure.read([{"extras":{"aidcInfrastructure":record}}],"wrong-hall").ok}
	var bad:Dictionary=record.duplicate(true);bad.items.append(bad.items[0].duplicate(true));checks.duplicate=not Infrastructure.valid(bad)
	bad=record.duplicate(true);bad.axes="glTF-y-up";checks.axes=not Infrastructure.valid(bad)
	bad=record.duplicate(true);bad.pipeRuns[0].flowLpm=-1;checks.negative_flow=not Infrastructure.valid(bad)
	bad=record.duplicate(true);bad.items[0].a.z=NAN;checks.nan=not Infrastructure.valid(bad)
	var info:Dictionary=Infrastructure.summary(record);checks.counts=int(info.pipe_runs)==record.pipeRuns.size() and int(info.segments.pipe)==record.items.filter(func(i:Dictionary)->bool:return i.kind=="pipe").size()
	var pipe:Dictionary=record.items.filter(func(i:Dictionary)->bool:return i.kind=="pipe")[0]
	var description:String=Infrastructure.describe(record,pipe);checks.pipe_details=description.contains("Design size: DN") and description.contains("L/min") and description.contains("CDU:") and description.contains("estimates")
	if record.has("rackConnections") and not record.rackConnections.is_empty():
		var grouped:Array=Infrastructure.grouped_items(record,"pipe").filter(func(i:Dictionary)->bool:return i.meta.get("kind")=="rack-handoff")
		checks.logical_handoffs=grouped.size()==record.rackConnections.size() and grouped.all(func(i:Dictionary)->bool:return i.meta.segmentCount>1)
		checks.planning_labels=Infrastructure.describe(record,grouped[0]).contains("Planning status: planned") and Infrastructure.describe(record,grouped[0]).contains("Equipment:")
		bad=record.duplicate(true);bad.rackConnections[0].points[0].x=NAN;checks.connection_nan=not Infrastructure.valid(bad)
		bad=record.duplicate(true);bad.rackConnections[0].branchRunId="unknown";checks.connection_reference=not Infrastructure.valid(bad)
		bad=record.duplicate(true);bad.rackConnections[0].circuit="return" if bad.rackConnections[0].circuit=="supply" else "supply";checks.connection_circuit=not Infrastructure.valid(bad)
		bad=record.duplicate(true);bad.rackConnections[0].points[0].z+=.1;checks.connection_start=not Infrastructure.valid(bad)
	if record.items.any(func(i:Dictionary)->bool:return i.kind=="service"):
		var service:Dictionary=Infrastructure.grouped_items(record,"service")[0]
		checks.service_limits=Infrastructure.describe(record,service).contains("not certified")
		var parent:=VBoxContainer.new();root.add_child(parent);var calls:Array=[]
		Infrastructure.add_controls(parent,record,func(item:Dictionary):calls.append(item))
		var options:Array=parent.find_children("*","OptionButton",true,false);var kinds:OptionButton=options[0]
		kinds.select(Infrastructure.KINDS.find("service"));kinds.item_selected.emit(kinds.selected)
		for button:Node in parent.find_children("*","Button",true,false):
			if button.text=="Locate selected element":button.pressed.emit()
		checks.locate_callback=calls.size()==1 and calls[0].kind=="service"
		for button:Node in parent.find_children("*","Button",true,false):
			if button.text=="Clear selected outline":button.pressed.emit()
		checks.clear_callback=calls.size()==2 and calls[1].is_empty()
	var passed:bool=checks.values().all(func(v:bool)->bool:return v);print(JSON.stringify({"passed":passed,"checks":checks,"summary":info}));quit(0 if passed else 1)
