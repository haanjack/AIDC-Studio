extends RefCounted

const JOIN_M := 0.00003

static func point(p: Dictionary) -> Vector3:
	return Vector3(p.x, p.z, -p.y)

static func complete(record: Dictionary, paths: Array) -> Array:
	if paths.size() != 2 or paths[0].connection.circuit == paths[1].connection.circuit:
		return paths
	if paths[0].branch.has("cduPort"):
		return paths
	var best := INF
	var result := paths
	for cdu: String in paths[0].branch.cduIds:
		if cdu not in paths[1].branch.cduIds: continue
		var trial: Array = []
		var length := 0.0
		for path: Dictionary in paths:
			var upstream := _upstream(record.pipeRuns, path.branch, cdu)
			if upstream.is_empty(): break
			var selected := path.duplicate()
			selected.upstream = upstream.sections
			selected.cdu = cdu
			trial.append(selected)
			length += upstream.length
		if trial.size() == 2 and length < best:
			result = trial
			best = length
	return result

static func _upstream(runs: Array, branch: Dictionary, cdu: String) -> Dictionary:
	var graph: Dictionary = {}
	var spans: Array = []
	var ports: Array[Vector3] = []
	var target := point(branch.points[0])
	var shared_trunk := runs.any(func(run: Dictionary) -> bool: return run.get("part") == "zone-trunk" and cdu in run.cduIds)
	graph[target] = {}
	for run: Dictionary in runs:
		if run.system != branch.system or cdu not in run.cduIds: continue
		if run.kind == "branch":
			# Split shared headers at each rack tap so the SU view can draw each span once.
			if shared_trunk or run.get("podId", "") == branch.get("podId", ""): graph[point(run.points[0])] = {}
			continue
		if run.kind in ["riser", "drop"]:
			# A clipped fragment beginning after the CDU socket cannot serve as a source.
			if run.get("part", "") != "adapter-tap" and not String(run.id).contains("#"):
				ports.append(point(run.points[0]))
		elif not shared_trunk and run.get("podId", "") != branch.get("podId", ""):
			continue
		var prior := point(run.points[0])
		graph[prior] = {}
		for index: int in range(1, run.points.size()):
			var next := point(run.points[index])
			graph[next] = {}
			if prior.distance_squared_to(next) > JOIN_M * JOIN_M:
				spans.append({"a": prior, "b": next, "radius": float(run.dnMM) / 2000.0 + 0.008})
			prior = next
	if ports.is_empty(): return {}
	for span: Dictionary in spans:
		var a: Vector3 = span.a
		var b: Vector3 = span.b
		var junctions: Array[Vector3] = []
		for node: Vector3 in graph:
			if Geometry3D.get_closest_point_to_segment(node, a, b).distance_squared_to(node) <= JOIN_M * JOIN_M:
				junctions.append(node)
		junctions.sort_custom(func(x: Vector3, y: Vector3) -> bool: return x.distance_squared_to(a) < y.distance_squared_to(a))
		for index: int in range(1, junctions.size()):
			var from := junctions[index - 1]
			var to := junctions[index]
			var radius := maxf(span.radius, graph[from].get(to, 0.0))
			graph[from][to] = radius
			graph[to][from] = radius
	# Search from the rack tap, then walk the result back from the first CDU socket reached.
	var pending := {target: 0.0}
	var visited: Dictionary = {}
	var next_step: Dictionary = {}
	while not pending.is_empty():
		var current: Vector3 = pending.keys()[0]
		for node: Vector3 in pending:
			if pending[node] < pending[current]: current = node
		var distance: float = pending[current]
		pending.erase(current)
		visited[current] = true
		if current in ports:
			var sections: Array = []
			while current != target:
				var next: Vector3 = next_step[current]
				sections.append({"a": current, "b": next, "radius": graph[current][next]})
				current = next
			if not sections.is_empty(): return {"sections": sections, "length": distance}
		for next: Vector3 in graph[current]:
			if visited.has(next): continue
			var cost := distance + current.distance_to(next)
			if cost < float(pending.get(next, INF)):
				pending[next] = cost
				next_step[next] = current
	return {}
