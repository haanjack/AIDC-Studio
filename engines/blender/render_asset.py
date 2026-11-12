"""Render an exported AIDC asset-review GLB with Blender Cycles (Windows / macOS).

blender --background --python engines/blender/render_asset.py -- \
    --input reference-aisle.glb --output aisle.png --blend aisle.blend

Run in Blender's bundled Python, not the system Python. The source GLB stays unchanged.
"""
from __future__ import annotations

import argparse
from pathlib import Path
import platform
import sys

import bpy
from mathutils import Vector


def arguments():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--input', type=Path, required=True)
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--blend', type=Path)
    parser.add_argument('--samples', type=int, default=128)
    parser.add_argument('--width', type=int, default=1920)
    parser.add_argument('--height', type=int, default=1080)
    parser.add_argument('--device', choices=['auto', 'cpu'], default='auto')
    parser.add_argument('--view', choices=['aisle', 'server', 'tray'], default='aisle')
    args = parser.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else [])
    if not args.input.is_file():
        parser.error('Input GLB does not exist')
    if min(args.samples, args.width, args.height) < 1:
        parser.error('Samples and image dimensions must be positive')
    for target in [args.output, args.blend]:
        if target and target.resolve() == args.input.resolve():
            parser.error('Output must not overwrite the source GLB')
    return args


def configure_device(scene, requested):
    scene.cycles.device = 'CPU'
    if requested == 'cpu':
        return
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
                return
        except (TypeError, RuntimeError):
            continue
    print('[AIDC] No supported Cycles GPU backend found; using CPU')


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
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(args.input.resolve()))
    scene = bpy.context.scene
    scene.unit_settings.system = 'METRIC'
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = args.samples
    scene.cycles.use_denoising = True
    configure_device(scene, args.device)
    world = bpy.data.worlds.new('AIDC neutral room')
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs['Color'].default_value = (.18, .21, .25, 1)
    world.node_tree.nodes['Background'].inputs['Strength'].default_value = .35
    scene.world = world
    # glTF Y-up -> Blender Z-up: (x, y, z) -> (x, -z, y).
    for x in [-1.2, 1.2]:
        area_light(f'AIDC aisle strip {x}', (x, .7, 3.2), 130, .12, 3)
    fill = area_light('AIDC camera fill', (-3, 3, 3.5), 180, 3, 3)
    fill.rotation_euler = (Vector((0, 0, 1.2)) - fill.location).to_track_quat('-Z', 'Y').to_euler()
    views = {
        'aisle': ((-2.8, 4.2, 1.65), (0, .1, 1.3)),
        'server': ((-.85, 1.35, 1.5), (-.36, .55, 1.25)),
        'tray': ((-.7, 2.2, 3.5), (0, .3, 2.72)),
    }
    position, target = views[args.view]
    data = bpy.data.cameras.new('AIDC review camera')
    camera = bpy.data.objects.new('AIDC review camera', data)
    bpy.context.collection.objects.link(camera)
    camera.location = position
    camera.rotation_euler = (Vector(target) - camera.location).to_track_quat('-Z', 'Y').to_euler()
    data.lens = 42
    data.clip_start = .02
    scene.camera = camera
    scene.view_settings.view_transform = 'AgX'
    scene.render.resolution_x = args.width
    scene.render.resolution_y = args.height
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'PNG'
    args.output.parent.mkdir(parents=True, exist_ok=True)
    scene.render.filepath = str(args.output.resolve())
    if args.blend:
        args.blend.parent.mkdir(parents=True, exist_ok=True)
        bpy.ops.file.pack_all()
        bpy.ops.wm.save_as_mainfile(filepath=str(args.blend.resolve()))
    bpy.ops.render.render(write_still=True)
    print(f'[AIDC] Render saved: {args.output.resolve()}')


if __name__ == '__main__':
    main()
