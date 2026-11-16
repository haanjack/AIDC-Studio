extends SceneTree
const Contract=preload("res://scripts/fidelity_contract.gd")
func _initialize()->void:
	var record:Dictionary={"schema":"aidc.tray-routing/1","hallId":"h","paths":3,"registeredPaths":2,"fallbackPaths":1,"sampledStrands":10,"maximumSampledStrands":32,"failures":[{"runId":"run-a","reason":"disconnected-trays"}],"physicalContinuity":"cabinet-collectors-and-breakouts-unbound","representation":"sampled-jackets-not-installed-cable-count","display":"sampled-jackets"}
	var node:Dictionary={"extras":{"aidcTrayRouting":record}};var original:String=JSON.stringify(node);var read:Dictionary=Contract.read_tray_routing([node,node])
	var checks:Dictionary={"legacy":Contract.read_tray_routing([{}]).ok,"legacy_empty":not Contract.read_tray_routing([{}]).present,"deduplicates":read.ok and read.summary.paths==3,"preserves_failure":read.summary.failures==[{"hallId":"h","runId":"run-a","reason":"disconnected-trays"}],"preserves_input":JSON.stringify(node)==original}
	for value:Variant in [-1,.5,INF,NAN,"1",null]:
		var bad:Dictionary=node.duplicate(true);bad.extras.aidcTrayRouting.paths=value;checks["reject_count_"+str(value)]=not Contract.read_tray_routing([bad]).ok
	for change:Array in [["registeredPaths",3],["failures",[]],["physicalContinuity","bound"],["display","unknown"],["hallId",""]]:
		var bad:Dictionary=node.duplicate(true);bad.extras.aidcTrayRouting[change[0]]=change[1];checks["reject_"+str(change)]=not Contract.read_tray_routing([bad]).ok
	var bad:Dictionary=node.duplicate(true);bad.extras.aidcTrayRouting.failures[0].reason="solved";checks.reject_failure=not Contract.read_tray_routing([bad]).ok
	bad=node.duplicate(true);bad.extras.aidcTrayRouting.sampledStrands=11;checks.conflicting_duplicate=not Contract.read_tray_routing([node,bad]).ok
	var passed:bool=checks.values().all(func(v:bool)->bool:return v);print(JSON.stringify({"passed":passed,"checks":checks}));quit(0 if passed else 1)
