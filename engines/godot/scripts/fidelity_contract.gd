extends RefCounted
## Renderer-neutral handoff validation, before any scene is accepted as current.
const MAX_SCENE_BYTES: int = 1073741824
const Infrastructure=preload("res://scripts/fidelity_infrastructure.gd")

static func read_tray_routing(nodes:Array)->Dictionary:
	var halls:Dictionary={}
	for node:Variant in nodes:
		if not node is Dictionary or not node.get("extras",{}) is Dictionary:continue
		var extras:Dictionary=node.get("extras",{})
		if not extras.has("aidcTrayRouting"):continue
		var record:Variant=extras.aidcTrayRouting
		if not record is Dictionary or record.get("schema")!="aidc.tray-routing/1" or not record.get("hallId") is String or record.hallId.is_empty():return {"ok":false,"error":"Invalid tray routing identity"}
		for key:String in ["paths","registeredPaths","fallbackPaths","sampledStrands","maximumSampledStrands"]:
			var value:Variant=record.get(key)
			if (not value is int and not value is float) or not is_finite(float(value)) or float(value)<0 or float(value)>2147483647 or float(value)!=floorf(float(value)):return {"ok":false,"error":"Invalid tray routing counts"}
		if record.paths!=record.registeredPaths+record.fallbackPaths or record.maximumSampledStrands<1 or not record.get("failures") is Array or record.failures.size()!=record.fallbackPaths:return {"ok":false,"error":"Inconsistent tray routing counts"}
		if record.get("physicalContinuity")!="cabinet-collectors-and-breakouts-unbound" or record.get("representation")!="sampled-jackets-not-installed-cable-count" or record.get("display") not in ["planning-lines","sampled-jackets"]:return {"ok":false,"error":"Unsupported tray routing representation"}
		var seen:Dictionary={}
		for failure:Variant in record.failures:
			if not failure is Dictionary or not failure.get("runId") is String or failure.runId.is_empty() or failure.get("reason") not in ["no-start-tray","no-end-tray","disconnected-trays","above-ceiling","unresolved"] or seen.has(failure.runId):return {"ok":false,"error":"Invalid tray route failure"}
			seen[failure.runId]=true
		if halls.has(record.hallId) and halls[record.hallId]!=record:return {"ok":false,"error":"Conflicting tray routing records"}
		halls[record.hallId]=record.duplicate(true)
	var summary:Dictionary={"paths":0,"registeredPaths":0,"fallbackPaths":0,"sampledStrands":0,"failures":[]}
	var ids:Array=halls.keys();ids.sort()
	for id:String in ids:
		var record:Dictionary=halls[id]
		for key:String in ["paths","registeredPaths","fallbackPaths","sampledStrands"]:summary[key]+=int(record[key])
		for failure:Dictionary in record.failures:summary.failures.append({"hallId":id,"runId":failure.runId,"reason":failure.reason})
	return {"ok":true,"present":not halls.is_empty(),"summary":summary}

static func read_port_speed_issues(nodes: Array) -> Dictionary:
	var issues: Array = []; var seen: Dictionary = {}
	for node: Variant in nodes:
		if not node is Dictionary or not node.get("extras",{}) is Dictionary: continue
		var physical: Variant = node.get("extras",{}).get("aidcCableGeometry",{})
		if not physical is Dictionary: return {"ok":false,"error":"Invalid physical cable metadata"}
		var entries: Variant = physical.get("portSpeedIssues",[])
		if not entries is Array or entries.size()>65536: return {"ok":false,"error":"Invalid port speed issues"}
		for issue: Variant in entries:
			if not issue is Dictionary or not issue.get("port") is String or issue.port.is_empty() or not physical.get("rackId") is String or physical.rackId.is_empty(): return {"ok":false,"error":"Invalid port speed issue identity"}
			for key: String in ["linkGbps","portGbps"]:
				if not (issue.get(key) is int or issue.get(key) is float) or not is_finite(float(issue[key])) or float(issue[key])<=0: return {"ok":false,"error":"Invalid port speed value"}
			if issue.linkGbps<=issue.portGbps: return {"ok":false,"error":"Port speed issue does not exceed its declared rate"}
			var record: Dictionary = {"rackId":physical.rackId,"port":issue.port,"linkGbps":issue.linkGbps,"portGbps":issue.portGbps}
			var signature: String = JSON.stringify(record)
			if not seen.has(signature): seen[signature]=true; issues.append(record)
	return {"ok":true,"issues":issues}

static func read_unresolved_local_collectors(nodes: Array) -> Dictionary:
	var issues: Array = []; var seen: Dictionary = {}
	for node: Variant in nodes:
		if not node is Dictionary or not node.get("extras",{}) is Dictionary: continue
		var physical: Variant = node.get("extras",{}).get("aidcCableGeometry",{})
		if not physical is Dictionary: return {"ok":false,"error":"Invalid physical cable metadata"}
		var entries: Variant = physical.get("unresolvedLocalCollectors",[])
		if not entries is Array or entries.size()>65536: return {"ok":false,"error":"Invalid unresolved collectors"}
		var count: Variant = physical.get("unresolvedLocalCollectorCount",entries.size())
		if not (count is int or count is float) or not is_finite(float(count)) or float(count)!=float(entries.size()): return {"ok":false,"error":"Unresolved collector count differs"}
		for issue: Variant in entries:
			if not issue is Dictionary or not issue.get("port") is String or issue.port.is_empty() or not physical.get("rackId") is String or physical.rackId.is_empty(): return {"ok":false,"error":"Invalid unresolved collector identity"}
			if issue.get("reason")!="shared-cage-breakout" or issue.get("handoff")!="unbound-representative-route": return {"ok":false,"error":"Unresolved collector claims a verified connection"}
			var keys: Variant = issue.get("connectionKeys")
			if not keys is Array or keys.is_empty() or keys.size()>256: return {"ok":false,"error":"Missing unresolved connection identity"}
			var unique: Dictionary = {}
			for key: Variant in keys:
				if not key is String or key.is_empty() or key.length()>4096 or unique.has(key): return {"ok":false,"error":"Invalid unresolved connection identity"}
				unique[key]=true
			var ordered: Array = keys.duplicate(); ordered.sort()
			var record: Dictionary = {"rackId":physical.rackId,"port":issue.port,"connectionKeys":ordered,"reason":issue.reason,"handoff":issue.handoff}
			var signature: String = JSON.stringify(record)
			if not seen.has(signature): seen[signature]=true; issues.append(record)
	return {"ok":true,"issues":issues}

static func vector(values: Array) -> Vector3:
	return Vector3(float(values[0]), float(values[1]), float(values[2]))

static func finite_vector(value: Variant) -> bool:
	if not value is Array or value.size() != 3: return false
	for number: Variant in value:
		if not (number is float or number is int) or not is_finite(float(number)): return false
	return true

static func valid_reflections(value: Variant, hall_id: Variant) -> bool:
	if not value is Dictionary or value.get("schema") != "aidc.reflection-volumes/1" or value.get("units") != "m" or value.get("axes") != "glTF-y-up" or not value.has("hallId") or value.get("hallId") != hall_id or not value.get("volumes") is Array or value.volumes.size() > 1024: return false
	var ids: Dictionary = {}
	for spec: Variant in value.volumes:
		if not spec is Dictionary or not spec.get("id") is String or spec.id.is_empty() or spec.id.length() > 200 or ids.has(spec.id) or spec.get("kind") not in ["aisle","service"] or not spec.get("sourceIds") is Array or spec.sourceIds.is_empty() or spec.sourceIds.size() > 1024: return false
		ids[spec.id] = true
		for id: Variant in spec.sourceIds:
			if not id is String or id.is_empty() or id.length() > 200: return false
		for key: String in ["center","size","capture"]:
			if not finite_vector(spec.get(key)): return false
			for n: Variant in spec[key]:
				if absf(float(n)) > 100000: return false
		for n: Variant in spec.size:
			if float(n) <= .05 or float(n) > 1000: return false
		var angle: Variant = spec.get("rotationYRad")
		if not (angle is int or angle is float) or not is_finite(float(angle)) or absf(float(angle)) > TAU: return false
		var local: Vector3 = Basis(Vector3.UP,float(angle)).inverse() * (vector(spec.capture)-vector(spec.center))
		var half: Vector3 = vector(spec.size)/2.0
		if absf(local.x) >= half.x or absf(local.y) >= half.y or absf(local.z) >= half.z: return false
	return true

static func read_handoff(path: String) -> Dictionary:
	if not FileAccess.file_exists(path):
		return {"ok": false, "error": "Handoff manifest does not exist"}
	var direct_glb: bool = path.get_extension().to_lower() == "glb"
	var manifest: Dictionary = {}
	var scene_spec: Dictionary = {}
	var scene_path: String = path
	if not direct_glb:
		var value: Variant = JSON.parse_string(FileAccess.get_file_as_string(path))
		if not value is Dictionary or value.get("schema") != "aidc.scene-handoff/1":
			return {"ok": false, "error": "Unsupported scene handoff"}
		manifest = value
		scene_spec = manifest.get("scene", {})
		if scene_spec.get("file") != "scene.glb" or scene_spec.get("units") != "m" or scene_spec.get("axes") != "glTF-y-up":
			return {"ok": false, "error": "Unsupported scene file, units or axes"}
		scene_path = path.get_base_dir().path_join("scene.glb")
	if not FileAccess.file_exists(scene_path):
		return {"ok": false, "error": "Scene GLB does not exist"}
	var scene_file := FileAccess.open(scene_path,FileAccess.READ)
	if not scene_file: return {"ok":false,"error":"Cannot read scene GLB"}
	var scene_length: int = scene_file.get_length()
	if scene_length > MAX_SCENE_BYTES:
		scene_file.close(); return {"ok":false,"error":"Scene exceeds the 1 GiB native asset limit"}
	var bytes: PackedByteArray = scene_file.get_buffer(scene_length); scene_file.close()
	var digest := HashingContext.new(); digest.start(HashingContext.HASH_SHA256); digest.update(bytes)
	var sha256: String = digest.finish().hex_encode()
	if direct_glb:
		scene_spec = {"file": path.get_file(), "sha256": sha256, "byteLength": bytes.size(), "units": "m", "axes": "glTF-y-up"}
		manifest = {"schema": "aidc.scene-handoff/1", "scene": scene_spec, "source": "embedded-glb-review"}
	if sha256 != scene_spec.get("sha256"):
		return {"ok": false, "error": "Scene SHA256 mismatch"}
	if bytes.size() < 20 or bytes.size() != int(scene_spec.get("byteLength", -1)):
		return {"ok": false, "error": "Truncated scene"}
	if bytes.decode_u32(0) != 0x46546c67 or bytes.decode_u32(4) != 2 or bytes.decode_u32(8) != bytes.size() or bytes.decode_u32(16) != 0x4e4f534a:
		return {"ok": false, "error": "Invalid GLB header"}
	var json_length: int = bytes.decode_u32(12)
	if json_length <= 0 or 20 + json_length > bytes.size():
		return {"ok": false, "error": "Invalid GLB JSON chunk"}
	var gltf: Variant = JSON.parse_string(bytes.slice(20, 20 + json_length).get_string_from_utf8())
	if not gltf is Dictionary or gltf.get("asset", {}).get("version") != "2.0":
		return {"ok": false, "error": "Invalid glTF JSON"}
	for dependency: Dictionary in gltf.get("buffers", []) + gltf.get("images", []):
		if dependency.has("uri") and not str(dependency.uri).begins_with("data:"):
			return {"ok": false, "error": "External scene dependencies are not portable"}
	var embedded_review: Dictionary = {}
	for node: Dictionary in gltf.get("nodes", []):
		if node.get("extras", {}).has("aidcReview"):
			if not embedded_review.is_empty():
				return {"ok": false, "error": "Multiple review cameras"}
			embedded_review = node.extras.aidcReview
	if direct_glb: manifest.review = embedded_review
	if embedded_review.is_empty() or embedded_review != manifest.get("review"):
		return {"ok": false, "error": "GLB camera/manifest mismatch"}
	if embedded_review.get("schema") != "aidc.review/1" or embedded_review.get("units") != "m" or embedded_review.get("axes") != "glTF-y-up":
		return {"ok": false, "error": "Unsupported scene review recipe"}
	if embedded_review.get("representation") == "project-hall":
		var context: Variant = embedded_review.get("project")
		if not context is Dictionary or not context.get("bounds") is Dictionary:
			return {"ok": false, "error": "Missing project scene identity"}
		for key: String in ["id", "hallId", "hallName", "revision"]:
			if not context.get(key) is String or context[key].is_empty():
				return {"ok": false, "error": "Invalid project scene identity"}
		for key: String in ["width", "depth", "height"]:
			var number: Variant = context.bounds.get(key)
			if not (number is float or number is int) or not is_finite(float(number)) or float(number) <= 0:
				return {"ok": false, "error": "Invalid project room bounds"}
	var camera: Dictionary = embedded_review.get("camera", {})
	for key in ["position", "target"]:
		var values: Variant = camera.get(key)
		if not values is Array or values.size() != 3:
			return {"ok": false, "error": "Invalid camera vector"}
		for number: Variant in values:
			if not (number is float or number is int) or not is_finite(float(number)):
				return {"ok": false, "error": "Non-finite camera"}
	var up: Variant = camera.get("up", [0, 1, 0])
	if not up is Array or up.size() != 3:
		return {"ok": false, "error": "Invalid camera up vector"}
	for number: Variant in up:
		if not (number is float or number is int) or not is_finite(float(number)):
			return {"ok": false, "error": "Non-finite camera up vector"}
	if vector(up).cross(vector(camera.target) - vector(camera.position)).length() < 0.000001:
		return {"ok": false, "error": "Camera up vector is aligned with its direction"}
	var fov: float = float(camera.get("verticalFovDeg", 0))
	if not is_finite(fov) or fov <= 5 or fov >= 140 or vector(camera.position).distance_to(vector(camera.target)) < 0.0001:
		return {"ok": false, "error": "Invalid camera pose"}
	var near_m: float = float(camera.get("nearM", 0.02)); var far_m: float = float(camera.get("farM", 150.0))
	if not is_finite(near_m) or not is_finite(far_m) or near_m <= 0 or far_m <= near_m:
		return {"ok": false, "error": "Invalid camera clipping planes"}
	var output: Dictionary = embedded_review.get("output", {})
	var views: Variant = embedded_review.get("views")
	if not views is Dictionary or views.is_empty() or views.size() > 64: return {"ok":false,"error":"Invalid review viewpoints"}
	for key: Variant in views:
		var pose: Variant = views[key]
		if not key is String or key.length() > 80 or not pose is Dictionary or not finite_vector(pose.get("position")) or not finite_vector(pose.get("target")): return {"ok":false,"error":"Invalid review viewpoint"}
		var pose_up: Vector3 = vector(pose.get("up",camera.get("up",[0,1,0]))) if finite_vector(pose.get("up",camera.get("up",[0,1,0]))) else Vector3.ZERO
		if pose_up.cross(vector(pose.target)-vector(pose.position)).length() < 0.000001: return {"ok":false,"error":"Invalid review viewpoint orientation"}
		if vector(pose.target).distance_to(vector(pose.position)) < 0.0001: return {"ok":false,"error":"Invalid review viewpoint target"}
		if pose.has("verticalFovDeg") and (not (pose.verticalFovDeg is int or pose.verticalFovDeg is float) or not is_finite(float(pose.verticalFovDeg)) or float(pose.verticalFovDeg) <= 5 or float(pose.verticalFovDeg) >= 140): return {"ok":false,"error":"Invalid review viewpoint field of view"}
		var view_near: Variant = pose.get("nearM",near_m); var view_far: Variant = pose.get("farM",far_m)
		if not (view_near is int or view_near is float) or not (view_far is int or view_far is float) or not is_finite(float(view_near)) or not is_finite(float(view_far)) or float(view_near) <= 0 or float(view_far) <= float(view_near): return {"ok":false,"error":"Invalid review viewpoint clipping planes"}
	for key in ["width", "height"]:
		var size_: int = int(output.get(key, 0))
		if size_ < 1 or size_ > 16384:
			return {"ok": false, "error": "Invalid output dimensions"}
	var palette: Dictionary = {}
	for node: Dictionary in gltf.get("nodes", []):
		var convention: Variant = node.get("extras", {}).get("aidcCableColors")
		if convention == null: continue
		if not convention is Dictionary or not palette.is_empty() or not convention.get("codes") is Dictionary:
			return {"ok": false, "error": "Invalid cable colour convention"}
		var hex := RegEx.new(); hex.compile("^#[0-9a-fA-F]{6}$")
		for role: String in ["roce", "ethernet", "oob", "storage", "ib", "other"]:
			var code: Variant = convention.codes.get(role)
			if not code is Dictionary or not code.get("color") is String or not hex.search(code.color) or not code.get("meaning") is String or code.meaning.length() > 80:
				return {"ok": false, "error": "Invalid cable colour code"}
			palette[role] = {"color": code.color.to_lower(), "meaning": code.meaning}
	var room: Dictionary = {}; var lighting: Dictionary = {}
	var seen_room: bool = false; var seen_lighting: bool = false
	for node: Dictionary in gltf.get("nodes", []):
		var extras: Dictionary = node.get("extras", {})
		if extras.has("aidcCollision"):
			var collision: Variant = extras.aidcCollision
			if not collision is Dictionary or not finite_vector(collision.get("size")) or not finite_vector(collision.get("center")):
				return {"ok": false, "error": "Invalid equipment collision envelope"}
			for dimension: Variant in collision.size:
				if float(dimension) <= 0 or float(dimension) > 10000: return {"ok": false, "error": "Invalid collision envelope dimensions"}
		if extras.has("aidcRoom"):
			if seen_room or not extras.aidcRoom is Dictionary: return {"ok": false, "error": "Invalid room context"}
			seen_room = true; room = extras.aidcRoom
			if room.get("schema") != "aidc.reference-room/1" or not finite_vector(room.get("min")) or not finite_vector(room.get("max")):
				return {"ok": false, "error": "Invalid room bounds"}
			for axis in range(3):
				if float(room.max[axis]) <= float(room.min[axis]): return {"ok": false, "error": "Empty room bounds"}
		if extras.has("aidcLighting"):
			if seen_lighting or not extras.aidcLighting is Dictionary: return {"ok": false, "error": "Invalid lighting context"}
			seen_lighting = true; lighting = extras.aidcLighting
			if lighting.get("schema") != "aidc.lighting-rig/1" or not lighting.get("lights") is Array or lighting.lights.is_empty() or lighting.lights.size() > 64:
				return {"ok": false, "error": "Invalid lighting rig"}
			var hex := RegEx.new(); hex.compile("^#[0-9a-fA-F]{6}$")
			for light: Variant in lighting.lights:
				if not light is Dictionary or not finite_vector(light.get("position")) or not light.get("color") is String or not hex.search(light.color):
					return {"ok": false, "error": "Invalid light position or colour"}
				if light.has("target") and (not finite_vector(light.target) or vector(light.target).distance_to(vector(light.position)) < 0.001):
					return {"ok": false, "error": "Invalid light target"}
				if light.has("up"):
					var direction: Vector3 = vector(light.target) - vector(light.position) if light.has("target") else Vector3.DOWN
					if not finite_vector(light.up) or vector(light.up).cross(direction).length() < 0.000001: return {"ok": false, "error": "Invalid light up vector"}
				for key: String in ["widthM", "depthM"]:
					if light.has(key) and (not (light[key] is int or light[key] is float) or not is_finite(float(light[key])) or float(light[key]) <= 0 or float(light[key]) > 10000):
						return {"ok": false, "error": "Invalid area light dimensions"}
				if light.has("areaEnergy") and (not (light.areaEnergy is int or light.areaEnergy is float) or not is_finite(float(light.areaEnergy)) or float(light.areaEnergy) <= 0 or float(light.areaEnergy) > 10000):
					return {"ok": false, "error": "Invalid area light energy"}
				for key: String in ["energy", "rangeM", "angleDeg"]:
					var number: Variant = light.get(key)
					if not (number is int or number is float) or not is_finite(float(number)) or float(number) <= 0 or float(number) > 100:
						return {"ok": false, "error": "Invalid light settings"}
	var analysis: Dictionary = {}; var analysis_seen: bool = false
	var analysis_project: Dictionary = embedded_review.get("project",{})
	var input_hash := RegEx.new(); input_hash.compile("^[a-f0-9]{64}$")
	for node: Dictionary in gltf.get("nodes",[]):
		var extras: Dictionary = node.get("extras",{})
		if not extras.has("aidcAnalysisContext"): continue
		var value: Variant = extras.aidcAnalysisContext
		if analysis_seen or not value is Dictionary: return {"ok":false,"error":"Invalid native analysis context"}
		analysis_seen = true
		if value.get("schema") != "aidc.native-analysis/1" or value.get("projectId") != analysis_project.get("id") or value.get("hallId") != analysis_project.get("hallId") or embedded_review.get("representation") != "project-hall": return {"ok":false,"error":"Scene analysis project/hall mismatch"}
		if not value.get("inputSha256") is String or not input_hash.search(value.inputSha256) or not value.get("solverVersion") is String or not value.solverVersion.begins_with("cfd-lite/") or value.get("caseKind") not in ["current","baseline","load","supply","containment","cooling-loss"] or value.get("containment") not in ["as-designed","none"]: return {"ok":false,"error":"Invalid native analysis identity"}
		analysis = value
	var reflections: Dictionary = {}; var seen_reflections: bool = false
	for node: Dictionary in gltf.get("nodes",[]):
		var extras: Dictionary = node.get("extras",{})
		if not extras.has("aidcReflectionVolumes"): continue
		if seen_reflections or not valid_reflections(extras.aidcReflectionVolumes,embedded_review.get("project",{}).get("hallId")): return {"ok":false,"error":"Invalid native reflection volumes"}
		seen_reflections = true; reflections = extras.aidcReflectionVolumes
	manifest.reflections = reflections
	manifest.analysis = analysis
	manifest.room = room; manifest.lighting = lighting
	var infrastructure:Dictionary=Infrastructure.read(gltf.get("nodes",[]),str(embedded_review.get("project",{}).get("hallId","")))
	if not infrastructure.ok:return infrastructure
	manifest.infrastructure=infrastructure.record
	return {"ok": true, "manifest": manifest, "scene_path": scene_path, "scene_bytes": bytes, "gltf": gltf, "cable_colors": palette}
