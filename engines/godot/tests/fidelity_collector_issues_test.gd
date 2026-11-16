extends SceneTree
const Contract=preload("res://scripts/fidelity_contract.gd")
func _initialize()->void:
	var node:Dictionary={"extras":{"aidcCableGeometry":{"rackId":"rack-a","unresolvedLocalCollectorCount":1,"unresolvedLocalCollectors":[{"port":"U1:UP1","connectionKeys":["link-b","link-a"],"reason":"shared-cage-breakout","handoff":"unbound-representative-route"}]}}}
	var original:String=JSON.stringify(node)
	var read:Dictionary=Contract.read_unresolved_local_collectors([node,node])
	var checks:Dictionary={"legacy":Contract.read_unresolved_local_collectors([{}]).ok,"deduplicates":read.ok and read.issues.size()==1,"retains_identities":read.issues[0].connectionKeys==["link-a","link-b"],"preserves_input":JSON.stringify(node)==original}
	for count:Variant in [-1,0,.5,INF,NAN,"1",null]:
		var invalid:Dictionary=node.duplicate(true);invalid.extras.aidcCableGeometry.unresolvedLocalCollectorCount=count
		checks["reject_count_"+str(count)]=not Contract.read_unresolved_local_collectors([invalid]).ok
	for change:Array in [["port",""],["reason","resolved"],["handoff","bound"],["connectionKeys",[]],["connectionKeys",["duplicate","duplicate"]],["connectionKeys",[3]]]:
		var invalid:Dictionary=node.duplicate(true);invalid.extras.aidcCableGeometry.unresolvedLocalCollectors[0][change[0]]=change[1]
		checks["reject_"+str(change)]=not Contract.read_unresolved_local_collectors([invalid]).ok
	var invalid:Dictionary=node.duplicate(true);invalid.extras.aidcCableGeometry.erase("rackId");checks.missing_rack=not Contract.read_unresolved_local_collectors([invalid]).ok
	invalid=node.duplicate(true);invalid.extras.aidcCableGeometry.erase("unresolvedLocalCollectors");checks.missing_entries=not Contract.read_unresolved_local_collectors([invalid]).ok
	invalid=node.duplicate(true);invalid.extras.aidcCableGeometry.unresolvedLocalCollectors="bad";checks.bad_entries=not Contract.read_unresolved_local_collectors([invalid]).ok
	var passed:bool=checks.values().all(func(v:bool)->bool:return v);print(JSON.stringify({"passed":passed,"checks":checks}));quit(0 if passed else 1)
