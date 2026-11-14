"""Render an exported AIDC asset-review GLB with Blender Cycles (Windows / macOS).

blender --background --python engines/blender/render_asset.py -- \
    --input reference-aisle.glb --output aisle.png --blend aisle.blend

Run in Blender's bundled Python, not the system Python. The source GLB stays unchanged.
"""
from __future__ import annotations

import argparse
import json
import math
from pathlib import Path
import platform
import sys
import time

import bpy
from mathutils import Matrix, Vector
sys.path.insert(0, str(Path(__file__).resolve().parent))
from asset_contract import read_glb, review_recipe, to_blender, camera_basis, lighting_recipe, linear_rgb, snapshot_glb


def arguments():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--input', type=Path, required=True)
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--blend', type=Path)
    parser.add_argument('--samples', type=int, default=128)
    parser.add_argument('--width', type=int)
    parser.add_argument('--height', type=int)
    parser.add_argument('--metadata', type=Path)
    parser.add_argument('--device', choices=['auto', 'cpu'], default='auto')
    parser.add_argument('--view', choices=['auto', 'aisle', 'server', 'tray', 'services', 'basket'], default='auto')
    args = parser.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else [])
    if not args.input.is_file():
        parser.error('Input GLB does not exist')
    if args.samples < 1 or any(value is not None and value < 1 for value in [args.width, args.height]):
        parser.error('Samples and image dimensions must be positive')
    if (args.width is None) != (args.height is None):
        parser.error('Width and height must be provided together')
    args.metadata = args.metadata or args.output.with_suffix('.render.json')
    for target in [args.output, args.blend, args.metadata]:
        if target and target.resolve() == args.input.resolve():
            parser.error('Output must not overwrite the source GLB')
    return args


def configure_device(scene, requested):
    scene.cycles.device = 'CPU'
    if requested == 'cpu':
        return 'CPU'
    preferences = bpy.context.preferences.addons['cycles'].preferences
    backends = ['METAL'] if platform.system() == 'Darwin' else ['OPTIX', 'CUDA', 'HIP', 'ONEAPI']
    for backend in backends:
        try:
            preferences.compute_device_type = backend
            preferences.get_devices()
            devices = [device for device in preferences.devices if device.type == backend]
            if devices:
                for device in preferences.devices:
                    device.use = device.type == backend
                scene.cycles.device = 'GPU'
                print(f'[AIDC] Cycles GPU: {backend}')
                return backend
        except (TypeError, RuntimeError):
            continue
    print('[AIDC] No supported Cycles GPU backend found; using CPU')
    return 'CPU'


def area_light(name, position, power, width, height):
    data = bpy.data.lights.new(name, 'AREA')
    data.energy = power
    data.shape = 'RECTANGLE'
    data.size = width
    data.size_y = height
    light = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(light)
    light.location = position
    return light


def main():
    args = arguments()
    started = time.perf_counter()
    source_snapshot, source_hash = snapshot_glb(args.input, args.output.parent / 'inputs')
    gltf = read_glb(source_snapshot)
    recipe = review_recipe(gltf)
    rig = lighting_recipe(gltf)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(source_snapshot.resolve()))
    scene = bpy.context.scene
    scene.unit_settings.system = 'METRIC'
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = args.samples
    scene.cycles.use_denoising = True
    backend = configure_device(scene, args.device)
    world = bpy.data.worlds.new('AIDC neutral room')
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs['Color'].default_value = (.18, .21, .25, 1)
    world.node_tree.nodes['Background'].inputs['Strength'].default_value = .35
    scene.world = world
    resolved_lights = []
    if rig:
        for index, spec in enumerate(rig['lights']):
            light = area_light(f'AIDC rig {index+1}', to_blender(spec['position']), spec['cyclesPowerW'], spec['widthM'], spec['depthM'])
            target = spec.get('target', [spec['position'][0], spec['position'][1]-1, spec['position'][2]])
            direction = Vector(to_blender(target))-light.location
            light.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
            light.data.color = linear_rgb(spec['color'])
            resolved_lights.append({'position': list(light.location), 'forward': list(direction.normalized()), 'colorLinear': list(light.data.color), 'powerW': light.data.energy, 'widthM': light.data.size, 'depthM': light.data.size_y})
    else:
        # Legacy GLBs without a renderer-neutral rig retain the previous review lighting.
        for x in [-1.2, 1.2]:
            area_light(f'AIDC aisle strip {x}', (x, .7, 3.2), 130, .12, 3)
        fill = area_light('AIDC camera fill', (-3, 3, 3.5), 180, 3, 3)
        fill.rotation_euler = (Vector((0, 0, 1.2)) - fill.location).to_track_quat('-Z', 'Y').to_euler()
    views = {
        'aisle': {'position': [-2.8, 1.65, -4.2], 'target': [0, 1.3, -.1]},
        'server': {'position': [-.85, 1.5, -1.35], 'target': [-.36, 1.25, -.55]},
        'tray': {'position': [-.7, 3.5, -2.2], 'target': [0, 2.72, -.3]},
        'services': {'position': [3.6, 1.65, -3.3], 'target': [2.8, 1.1, 0]},
        'basket': {'position': [3.6, 3.6, -1.6], 'target': [2.4, 2.75, .1]},
    }
    if recipe:
        views.update(recipe.get('views', {}))
    camera_spec = recipe['camera'] if recipe and args.view == 'auto' else {**views['aisle' if args.view == 'auto' else args.view], 'verticalFovDeg': 46}
    basis = camera_basis(camera_spec)
    data = bpy.data.cameras.new('AIDC review camera')
    camera = bpy.data.objects.new('AIDC review camera', data)
    bpy.context.collection.objects.link(camera)
    camera.location = to_blender(camera_spec['position'])
    camera.rotation_euler = Matrix(basis).to_quaternion().to_euler()
    # Match the browser's vertical FOV. Blender's default horizontal sensor fitting cropped the aisle.
    data.sensor_fit = 'VERTICAL'
    data.sensor_height = 24
    data.lens = data.sensor_height / (2 * math.tan(math.radians(camera_spec['verticalFovDeg']) / 2))
    data.clip_start = camera_spec.get('nearM', .02)
    data.clip_end = camera_spec.get('farM', 150)
    scene.camera = camera
    scene.view_settings.view_transform = 'AgX'
    output = recipe['output'] if recipe else {'width': 1920, 'height': 1080}
    scene.render.resolution_x = args.width or output['width']
    scene.render.resolution_y = args.height or output['height']
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'PNG'
    args.output.parent.mkdir(parents=True, exist_ok=True)
    scene.render.filepath = str(args.output.resolve())
    if args.blend:
        args.blend.parent.mkdir(parents=True, exist_ok=True)
        bpy.ops.file.pack_all()
        bpy.ops.wm.save_as_mainfile(filepath=str(args.blend.resolve()))
    bpy.ops.render.render(write_still=True)
    meshes = [obj for obj in scene.objects if obj.type == 'MESH']
    for mesh in bpy.data.meshes:
        mesh.calc_loop_triangles()
    report = {
        'schema': 'aidc.render/1', 'blenderVersion': bpy.app.version_string, 'engine': 'CYCLES',
        'deviceBackend': backend, 'processor': platform.processor(), 'platform': platform.platform(),
        'inputSha256': source_hash, 'input': str(args.input.resolve()), 'inputSnapshot': str(source_snapshot.resolve()), 'recipe': recipe,
        'camera': camera_spec, 'width': scene.render.resolution_x, 'height': scene.render.resolution_y,
        'lighting': {'source': 'embedded-rig' if rig else 'legacy-review-fallback', 'rig': rig, 'resolved': resolved_lights, 'axes': 'Blender-z-up', 'calibration': 'visual-reference-not-photometric'},
        'resolvedCamera': {'position': list(camera.location), 'forward': list(camera.rotation_euler.to_matrix() @ Vector((0, 0, -1))), 'up': list(camera.rotation_euler.to_matrix() @ Vector((0, 1, 0))), 'nearM': data.clip_start, 'farM': data.clip_end},
        'samples': args.samples, 'viewTransform': scene.view_settings.view_transform,
        'meshObjects': len(meshes), 'triangles': sum(len(obj.data.loop_triangles) for obj in meshes),
        'materials': len(bpy.data.materials), 'images': len(bpy.data.images),
        'elapsedSeconds': round(time.perf_counter() - started, 3), 'output': str(args.output.resolve()),
    }
    args.metadata.parent.mkdir(parents=True, exist_ok=True)
    args.metadata.write_text(json.dumps(report, indent=2), encoding='utf-8')
    print(f'[AIDC] Render saved: {args.output.resolve()}')
    print(f'[AIDC] Render report: {args.metadata.resolve()}')


if __name__ == '__main__':
    main()
