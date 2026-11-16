extends SceneTree
const Contract=preload("res://scripts/fidelity_contract.gd")
func _initialize()->void:
	var node:Dictionary={"extras":{"aidcCableGeometry":{"rackId":"rack-a","portSpeedIssues":[{"port":"U1:UP1","linkGbps":100,"portGbps":10}]}}}
	var checks:Dictionary={"legacy":Contract.read_port_speed_issues([{}]).ok,"deduplicates":Contract.read_port_speed_issues([node,node]).issues.size()==1}
	for value:Variant in [0,-1,"100",INF,NAN,null]:
		var invalid:Dictionary=node.duplicate(true);invalid.extras.aidcCableGeometry.portSpeedIssues[0].linkGbps=value
		checks["reject_"+str(value)]=not Contract.read_port_speed_issues([invalid]).ok
	var invalid:Dictionary=node.duplicate(true);invalid.extras.aidcCableGeometry.portSpeedIssues[0].linkGbps=10;checks.not_exceeded=not Contract.read_port_speed_issues([invalid]).ok
	invalid=node.duplicate(true);invalid.extras.aidcCableGeometry.erase("rackId");checks.missing_identity=not Contract.read_port_speed_issues([invalid]).ok
	invalid=node.duplicate(true);invalid.extras.aidcCableGeometry.portSpeedIssues="bad";checks.bad_entries=not Contract.read_port_speed_issues([invalid]).ok
	var passed:bool=checks.values().all(func(v:bool)->bool:return v);print(JSON.stringify({"passed":passed,"checks":checks}));quit(0 if passed else 1)
