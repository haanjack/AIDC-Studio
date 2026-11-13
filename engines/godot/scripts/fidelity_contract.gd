extends RefCounted
## Renderer-neutral handoff validation, before any scene is accepted as current.

static func vector(values: Array) -> Vector3:
	return Vector3(float(values[0]), float(values[1]), float(values[2]))

static func read_handoff(path: String) -> Dictionary:
	if not FileAccess.file_exists(path):
		return {"ok": false, "error": "Handoff manifest does not exist"}
	var value: Variant = JSON.parse_string(FileAccess.get_file_as_string(path))
	if not value is Dictionary or value.get("schema") != "aidc.scene-handoff/1":
		return {"ok": false, "error": "Unsupported scene handoff"}
	var manifest: Dictionary = value
	var scene_spec: Dictionary = manifest.get("scene", {})
	if scene_spec.get("file") != "scene.glb" or scene_spec.get("units") != "m" or scene_spec.get("axes") != "glTF-y-up":
		return {"ok": false, "error": "Unsupported scene file, units or axes"}
	var scene_path: String = path.get_base_dir().path_join("scene.glb")
	if not FileAccess.file_exists(scene_path):
		return {"ok": false, "error": "Scene GLB does not exist"}
	if FileAccess.get_sha256(scene_path) != scene_spec.get("sha256"):
		return {"ok": false, "error": "Scene SHA256 mismatch"}
	var bytes: PackedByteArray = FileAccess.get_file_as_bytes(scene_path)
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
	var embedded_review: Dictionary = {}
	for node: Dictionary in gltf.get("nodes", []):
		if node.get("extras", {}).has("aidcReview"):
			if not embedded_review.is_empty():
				return {"ok": false, "error": "Multiple review cameras"}
			embedded_review = node.extras.aidcReview
	if embedded_review.is_empty() or embedded_review != manifest.get("review"):
		return {"ok": false, "error": "GLB camera/manifest mismatch"}
	var camera: Dictionary = embedded_review.get("camera", {})
	for key in ["position", "target"]:
		var values: Variant = camera.get(key)
		if not values is Array or values.size() != 3:
			return {"ok": false, "error": "Invalid camera vector"}
		for number: Variant in values:
			if not (number is float or number is int) or not is_finite(float(number)):
				return {"ok": false, "error": "Non-finite camera"}
	var fov: float = float(camera.get("verticalFovDeg", 0))
	if not is_finite(fov) or fov <= 5 or fov >= 140 or vector(camera.position).distance_to(vector(camera.target)) < 0.0001:
		return {"ok": false, "error": "Invalid camera pose"}
	var output: Dictionary = embedded_review.get("output", {})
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
	return {"ok": true, "manifest": manifest, "scene_path": scene_path, "gltf": gltf, "cable_colors": palette}
