extends RefCounted
## Lossless solver fields and conservative massless-tracer integration. Plan axes: x/y, z up.

var header: Dictionary = {}
var sha256: String = ""
var dims := Vector3i.ZERO
var origin := Vector3.ZERO
var cs: float = 1.0
var temperature := PackedFloat32Array()
var velocity := PackedFloat32Array()
var solid := PackedByteArray()
var faces: Array[PackedByteArray] = []
var max_speed: float = 0.0
var step_status: String = "stationary"

static func digest(bytes: PackedByteArray) -> String:
	var hash := HashingContext.new(); hash.start(HashingContext.HASH_SHA256); hash.update(bytes)
	return hash.finish().hex_encode()

func load_packet(bytes: PackedByteArray, expected_sha: String, scene_sha: String) -> Dictionary:
	if bytes.size() < 16 or bytes.size() > 268435456: return {"ok": false, "error": "Invalid field size"}
	sha256 = digest(bytes)
	if not expected_sha.is_empty() and sha256 != expected_sha: return {"ok": false, "error": "Field SHA256 mismatch"}
	if bytes.decode_u32(0) != 0x46444941 or bytes.decode_u32(4) != 1 or bytes.decode_u32(8) != bytes.size(): return {"ok": false, "error": "Invalid field container"}
	var json_size: int = bytes.decode_u32(12)
	if json_size < 2 or json_size > 4194304 or 16+json_size > bytes.size(): return {"ok": false, "error": "Invalid field metadata size"}
	var meta: Variant = JSON.parse_string(bytes.slice(16,16+json_size).get_string_from_utf8())
	if not meta is Dictionary or meta.get("schema") != "aidc.native-field/1" or meta.get("provenance") != "solver" or meta.get("axes") != "plan-z-up" or meta.get("units") != "m" or meta.get("floatEncoding") != "f32-le": return {"ok": false, "error": "Unsupported numerical field"}
	if not scene_sha.is_empty() and meta.get("sceneSha256") != scene_sha: return {"ok": false, "error": "Field belongs to another scene"}
	for key: String in ["projectId","hallId"]:
		if not meta.get(key) is String or meta[key].is_empty(): return {"ok": false, "error": "Missing field project/hall"}
	for key: String in ["step","residual"]:
		if not (meta.get(key) is float or meta.get(key) is int) or not is_finite(float(meta[key])) or float(meta[key]) < 0: return {"ok": false, "error": "Invalid field solver metrics"}
	if float(meta.step) != floor(float(meta.step)): return {"ok": false, "error": "Invalid field solver step"}
	if not meta.get("inputsJSON") is String or digest(meta.inputsJSON.to_utf8_buffer()) != meta.get("inputSha256"): return {"ok": false, "error": "Field input SHA256 mismatch"}
	var inputs: Variant = JSON.parse_string(meta.inputsJSON)
	if not inputs is Dictionary or not inputs.get("project") is Dictionary or not inputs.get("options") is Dictionary: return {"ok": false, "error": "Invalid field captured inputs"}
	if inputs.get("schema") != "aidc.thermal-experiment/1" or inputs.get("solverVersion") != meta.get("solverVersion") or inputs.project.get("id") != meta.projectId or inputs.options.get("hallId") != meta.hallId: return {"ok": false, "error": "Field input identity mismatch"}
	if not str(meta.get("solverVersion", "")).begins_with("cfd-lite/") or not meta.get("converged") is bool or not meta.get("caseKind") in ["current","baseline","load","supply","containment","cooling-loss"]: return {"ok": false, "error": "Invalid field provenance"}
	var grid: Variant = meta.get("grid")
	if not grid is Dictionary: return {"ok": false, "error": "Missing field grid"}
	for key: String in ["nx", "ny", "nz"]:
		if not (grid.get(key) is float or grid.get(key) is int): return {"ok": false, "error": "Invalid field dimension type"}
		var value: float = float(grid.get(key, 0))
		if not is_finite(value) or value < 1 or value > 2048 or value != floor(value): return {"ok": false, "error": "Invalid field dimensions"}
	dims = Vector3i(int(grid.nx), int(grid.ny), int(grid.nz)); cs = float(grid.get("cellSize", 0))
	var base: Variant = grid.get("origin")
	if not is_finite(cs) or cs <= 0 or not base is Dictionary: return {"ok": false, "error": "Invalid field cell size/origin"}
	for key: String in ["x", "y", "z"]:
		if not (base.get(key) is float or base.get(key) is int) or not is_finite(float(base[key])): return {"ok": false, "error": "Invalid field origin"}
	origin = Vector3(float(base.x), float(base.y), float(base.z))
	var n: int = dims.x*dims.y*dims.z
	if n > 10000000: return {"ok": false, "error": "Field cell budget exceeded"}
	var sizes: Array[int] = [n,3*n,n,(dims.x+1)*dims.y*dims.z,dims.x*(dims.y+1)*dims.z,dims.x*dims.y*(dims.z+1)]
	var offset: int = int(ceil((16.0+json_size)/4.0))*4
	var expected_size: int = offset
	for i: int in sizes.size(): expected_size += int(ceil(float(sizes[i]*(4 if i < 2 else 1))/4.0))*4
	if expected_size != bytes.size(): return {"ok": false, "error": "Field array lengths mismatch"}
	temperature = bytes.slice(offset,offset+n*4).to_float32_array(); offset += n*4
	velocity = bytes.slice(offset,offset+n*12).to_float32_array(); offset += n*12
	var masks: Array[PackedByteArray] = []
	for i: int in range(2,6):
		var mask: PackedByteArray = bytes.slice(offset,offset+sizes[i]); offset += int(ceil(float(sizes[i])/4.0))*4
		for value: int in mask:
			if value not in [0,1] and not (i >= 3 and value == 2): return {"ok": false, "error": "Invalid field obstacle flag"}
		masks.append(mask)
	for value: float in temperature:
		if not is_finite(value): return {"ok": false, "error": "Non-finite field temperature"}
	for value: float in velocity:
		if not is_finite(value): return {"ok": false, "error": "Non-finite field velocity"}
	solid = masks[0]; faces = [masks[1],masks[2],masks[3]]; header = meta
	max_speed = 0.0
	for i: int in n: max_speed = maxf(max_speed,Vector3(velocity[3*i],velocity[3*i+1],velocity[3*i+2]).length())
	return {"ok": true, "sha256": sha256, "cells": n}

func fluid_cell(point: Vector3) -> int:
	if not point.is_finite(): return -1
	var cell := Vector3i(floori((point.x-origin.x)/cs),floori((point.y-origin.y)/cs),floori((point.z-origin.z)/cs))
	if cell.x < 0 or cell.y < 0 or cell.z < 0 or cell.x >= dims.x or cell.y >= dims.y or cell.z >= dims.z: return -1
	var index: int = cell.x+dims.x*(cell.y+dims.y*cell.z)
	return -1 if solid[index] else index

func sample_flow(point: Vector3) -> Vector3:
	if fluid_cell(point) < 0: return Vector3(INF,INF,INF)
	var g: Vector3 = (point-origin)/cs-Vector3.ONE*.5
	var a := Vector3i(clampi(floori(g.x),0,dims.x-1),clampi(floori(g.y),0,dims.y-1),clampi(floori(g.z),0,dims.z-1))
	var b := Vector3i(mini(a.x+1,dims.x-1),mini(a.y+1,dims.y-1),mini(a.z+1,dims.z-1))
	var f := Vector3(clampf(g.x-a.x,0,1),clampf(g.y-a.y,0,1),clampf(g.z-a.z,0,1))
	var vx: float = 0.0; var vy: float = 0.0; var vz: float = 0.0; var total: float = 0.0
	for corner: int in 8:
		var weight: float = (f.x if corner&1 else 1-f.x)*(f.y if corner&2 else 1-f.y)*(f.z if corner&4 else 1-f.z)
		if weight < 1e-12: continue
		var cell: int = (b.x if corner&1 else a.x)+dims.x*((b.y if corner&2 else a.y)+dims.y*(b.z if corner&4 else a.z))
		if solid[cell]: continue
		vx += velocity[cell*3]*weight; vy += velocity[cell*3+1]*weight; vz += velocity[cell*3+2]*weight; total += weight
	return Vector3(vx/total,vy/total,vz/total) if total > 1e-12 else Vector3(INF,INF,INF)

func fluid_segment(start: Vector3, end: Vector3) -> bool:
	if fluid_cell(start) < 0 or fluid_cell(end) < 0: return false
	var cell := Vector3i(floori((start.x-origin.x)/cs),floori((start.y-origin.y)/cs),floori((start.z-origin.z)/cs))
	var target := Vector3i(floori((end.x-origin.x)/cs),floori((end.y-origin.y)/cs),floori((end.z-origin.z)/cs))
	var delta: Vector3 = end-start; var direction := Vector3i(signi(int(signf(delta.x))),signi(int(signf(delta.y))),signi(int(signf(delta.z))))
	var step := Vector3(INF,INF,INF); var crossing := Vector3(INF,INF,INF)
	for axis: int in 3:
		if delta[axis] != 0:
			step[axis] = cs/absf(delta[axis]); crossing[axis] = (origin[axis]+(cell[axis]+(1 if direction[axis] > 0 else 0))*cs-start[axis])/delta[axis]
	for _visited: int in dims.x+dims.y+dims.z+3:
		if cell == target: return true
		var nearest: float = minf(crossing.x,minf(crossing.y,crossing.z)); var cross: int = 0
		for axis: int in 3:
			if crossing[axis] <= nearest+1e-7: cross |= 1<<axis
		for subset: int in range(1,8):
			if subset&~cross: continue
			var adjacent: Vector3i = cell
			for axis: int in 3:
				if subset&(1<<axis): adjacent[axis] += direction[axis]
			if adjacent.x < 0 or adjacent.y < 0 or adjacent.z < 0 or adjacent.x >= dims.x or adjacent.y >= dims.y or adjacent.z >= dims.z or solid[adjacent.x+dims.x*(adjacent.y+dims.y*adjacent.z)]: return false
			if subset&1 and faces[0][cell.x+(1 if direction.x > 0 else 0)+(dims.x+1)*(adjacent.y+dims.y*adjacent.z)] == 1: return false
			if subset&2 and faces[1][adjacent.x+dims.x*(cell.y+(1 if direction.y > 0 else 0)+(dims.y+1)*adjacent.z)] == 1: return false
			if subset&4 and faces[2][adjacent.x+dims.x*(adjacent.y+dims.y*(cell.z+(1 if direction.z > 0 else 0)))] == 1: return false
		for axis: int in 3:
			if cross&(1<<axis): cell[axis] += direction[axis]; crossing[axis] += step[axis]
	return false

func advect(point: Vector3, seconds: float, budget: int = 128) -> Vector3:
	step_status = "invalid"
	if not is_finite(seconds) or seconds < 0 or fluid_cell(point) < 0: return point
	if seconds == 0: step_status = "stationary"; return point
	var remaining: float = seconds
	for _iteration: int in budget:
		var velocity0: Vector3 = sample_flow(point)
		if not velocity0.is_finite(): return point
		var speed: float = velocity0.length()
		if speed < 1e-8: step_status = "stationary"; return point
		var dt: float = minf(remaining,cs*.25/maxf(.01,maxf(speed,max_speed)))
		var midpoint: Vector3 = point+velocity0*dt*.5
		if not fluid_segment(point,midpoint): step_status = "blocked"; return point
		var velocity1: Vector3 = sample_flow(midpoint)
		if not velocity1.is_finite(): return point
		var next: Vector3 = point+velocity1*dt
		if not fluid_segment(point,next): step_status = "blocked"; return point
		point = next; remaining -= dt
		if remaining <= 1e-9: step_status = "moved"; return point
	step_status = "budget"; return point
