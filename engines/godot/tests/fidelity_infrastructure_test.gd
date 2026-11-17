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
	var passed:bool=checks.values().all(func(v:bool)->bool:return v);print(JSON.stringify({"passed":passed,"checks":checks,"summary":info}));quit(0 if passed else 1)
