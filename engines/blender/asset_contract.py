"""Pure Python validation of the AIDC GLB review contract; no Blender dependency."""
import json
import hashlib
import math
import os
import re
from pathlib import Path
import struct
import tempfile


def snapshot_glb(source: Path, directory: Path):
    """Freeze the bytes used for import, even if a browser later replaces its latest export."""
    data = source.read_bytes()
    digest = hashlib.sha256(data).hexdigest()
    directory.mkdir(parents=True, exist_ok=True)
    target = directory / f'{digest}.glb'
    if target.exists():
        if hashlib.sha256(target.read_bytes()).hexdigest() != digest:
            raise ValueError('Corrupt existing GLB snapshot')
    else:
        with tempfile.NamedTemporaryFile(dir=directory, suffix='.tmp', delete=False) as temporary:
            temporary.write(data)
            pending = Path(temporary.name)
        os.replace(pending, target)
    return target, digest


def read_glb(path: Path):
    data = path.read_bytes()
    if len(data) < 20 or data[:4] != b'glTF':
        raise ValueError('Input is not a binary glTF file')
    version, length, json_length, chunk_type = struct.unpack_from('<IIII', data, 4)
    if version != 2 or length != len(data) or chunk_type != 0x4e4f534a or 20 + json_length > len(data):
        raise ValueError('Invalid GLB header or JSON chunk')
    return json.loads(data[20:20 + json_length])


def finite_vector(value):
    return isinstance(value, (list, tuple)) and len(value) == 3 and all(
        isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) for v in value)


def cross(a, b):
    return (a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0])


def normalized(vector):
    length = math.sqrt(sum(v*v for v in vector))
    if length < 1e-8:
        raise ValueError('Orientation vectors must not be zero or parallel')
    return tuple(v/length for v in vector)


def validate_camera(camera):
    position, target, fov = camera['position'], camera['target'], camera['verticalFovDeg']
    up = camera.get('up', [0, 1, 0])
    if not all(finite_vector(v) for v in [position, target, up]):
        raise ValueError('Camera vectors must contain three finite numbers')
    if not math.isfinite(fov) or not 5 < fov < 140:
        raise ValueError('Camera vertical field of view is invalid')
    if sum((a - b) ** 2 for a, b in zip(position, target)) < 1e-8:
        raise ValueError('Camera position and target must differ')
    normalized(cross(tuple(b-a for a, b in zip(position, target)), up))
    near, far = camera.get('nearM', .02), camera.get('farM', 150)
    if not all(isinstance(v, (int, float)) and math.isfinite(v) for v in [near, far]) or not 0 < near < far:
        raise ValueError('Camera clipping planes must be finite and ordered')
    return camera


def camera_basis(camera):
    """Blender rotation matrix: local X right, Y up, -Z forward; retain camera roll."""
    validate_camera(camera)
    return orientation_basis(camera['position'], camera['target'], camera.get('up', [0, 1, 0]))


def orientation_basis(position, target, up):
    forward = normalized(to_blender(tuple(b-a for a, b in zip(position, target))))
    right = normalized(cross(forward, to_blender(up)))
    up = cross(right, forward)
    return tuple(tuple(column[row] for column in [right, up, tuple(-v for v in forward)]) for row in range(3))


def light_basis(light):
    position = light['position']
    target = light.get('target', [position[0], position[1]-1, position[2]])
    direction = normalized(tuple(b-a for a, b in zip(position, target)))
    up = light.get('up', [0, 0, -1] if abs(direction[1]) > .99 else [0, 1, 0])
    return orientation_basis(position, target, up)


def lighting_recipe(gltf):
    candidates = [node['extras']['aidcLighting'] for node in gltf.get('nodes', []) if 'aidcLighting' in node.get('extras', {})]
    if not candidates:
        return None
    if len(candidates) != 1 or not isinstance(candidates[0], dict):
        raise ValueError('Expected one lighting rig')
    rig = candidates[0]
    if rig.get('schema') != 'aidc.lighting-rig/1' or not isinstance(rig.get('lights'), list) or not 1 <= len(rig['lights']) <= 64:
        raise ValueError('Invalid lighting rig')
    for light in rig['lights']:
        if not isinstance(light, dict) or not finite_vector(light.get('position')) or not re.fullmatch(r'#[0-9a-fA-F]{6}', str(light.get('color'))):
            raise ValueError('Invalid light position or colour')
        if 'target' in light and (not finite_vector(light['target']) or sum((a-b)**2 for a, b in zip(light['position'], light['target'])) < 1e-6):
            raise ValueError('Invalid light target')
        if 'up' in light and not finite_vector(light['up']):
            raise ValueError('Invalid light up vector')
        light_basis(light)  # Reject zero/parallel up vectors before importing any geometry.
        for key in ['cyclesPowerW', 'widthM', 'depthM']:
            value = light.get(key)
            if not isinstance(value, (int, float)) or isinstance(value, bool) or not math.isfinite(value) or value <= 0:
                raise ValueError(f'Invalid light {key}')
    return rig


def linear_rgb(hex_color):
    srgb = [int(hex_color[i:i+2], 16)/255 for i in [1, 3, 5]]
    return tuple(v/12.92 if v <= .04045 else ((v+.055)/1.055)**2.4 for v in srgb)


def review_recipe(gltf):
    candidates = [node.get('extras', {}).get('aidcReview') for node in gltf.get('nodes', [])]
    recipe = next((value for value in candidates if value is not None), None)
    if recipe is None:
        return None
    if recipe.get('schema') != 'aidc.review/1' or recipe.get('units') != 'm' or recipe.get('axes') != 'glTF-y-up':
        raise ValueError('Unsupported AIDC review recipe')
    validate_camera(recipe['camera'])
    if not all(isinstance(recipe['output'][key], int) and 1 <= recipe['output'][key] <= 16384 for key in ['width', 'height']):
        raise ValueError('Invalid review output dimensions')
    return recipe


def to_blender(vector):
    """glTF Y-up right-handed metres -> Blender Z-up right-handed metres."""
    return (vector[0], -vector[2], vector[1])
