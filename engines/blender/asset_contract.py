"""Pure Python validation of the AIDC GLB review contract; no Blender dependency."""
import json
import hashlib
import math
import os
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


def validate_camera(camera):
    position, target, fov = camera['position'], camera['target'], camera['verticalFovDeg']
    if len(position) != 3 or len(target) != 3 or not all(math.isfinite(v) for v in position + target):
        raise ValueError('Camera vectors must contain three finite numbers')
    if not math.isfinite(fov) or not 5 < fov < 140:
        raise ValueError('Camera vertical field of view is invalid')
    if sum((a - b) ** 2 for a, b in zip(position, target)) < 1e-8:
        raise ValueError('Camera position and target must differ')
    return camera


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
