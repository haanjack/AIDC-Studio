"""Blender VSE encoder for the verified, display-referred native frame sequence.

blender --background --factory-startup --python-exit-code 2 --python tools/quality/encode-motion.py -- --input <motion-review.json>
"""
import argparse
import hashlib
import json
import pathlib
import struct
import sys
import time
import bpy
import numpy as np

parser = argparse.ArgumentParser()
parser.add_argument('--input', required=True)
args = parser.parse_args(sys.argv[sys.argv.index('--') + 1:])
report_path = pathlib.Path(args.input).resolve()
report = json.loads(report_path.read_text(encoding='utf8'))
assert report['passed'] and report['fps'] in (30, 60)
directory = report_path.parent
width, height = report['output_pixels']
# The bundled H.264 encoder requires even dimensions. VP9 preserves an odd native
# frame size without padding, cropping or resampling the verified source pixels.
use_vp9 = width % 2 != 0 or height % 2 != 0
output = directory / ('motion.webm' if use_vp9 else 'motion.mp4')
assert not output.exists(), 'Use a fresh review directory; do not overwrite prior evidence'
frames = report['frames']
assert len(frames) > 1
paths = []
stage_start = time.monotonic()
for i, frame in enumerate(frames):
    assert frame['frame'] == i
    path = (directory / frame['file']).resolve()
    assert directory in path.parents
    data = path.read_bytes()
    assert hashlib.sha256(data).hexdigest() == frame['sha256']
    if report.get('raw_format') == 'rgba':
        assert report['raw_layout'] == 'top-down RGBA8 without mipmaps'
        assert len(data) == width * height * 4
        # Fast, vectorized channel conversion into an uncompressed standard BMP. Blender's
        # bundled image loader cannot read the tested uncompressed DDS variant.
        pixels = np.frombuffer(data, dtype=np.uint8).reshape(height, width, 4)
        bgra = pixels[:, :, [2, 1, 0, 3]].tobytes()
        header = bytearray(122)
        struct.pack_into('<2sIHHI', header, 0, b'BM', 122 + len(bgra), 0, 0, 122)
        struct.pack_into('<IiiHHIIiiII', header, 14, 108, width, -height, 1, 32, 3, len(bgra), 0, 0, 0, 0)
        struct.pack_into('<IIIII', header, 54, 0xff0000, 0xff00, 0xff, 0xff000000, 0x73524742)
        stage = directory / 'encode-input'
        stage.mkdir(exist_ok=True)
        path = stage / f'frame-{i:04d}.bmp'
        payload = header + bgra
        if path.exists():
            assert path.read_bytes() == payload, 'Existing staged pixels differ from the verified raw frame'
        else:
            path.write_bytes(payload)
    paths.append(path)
stage_seconds = time.monotonic() - stage_start

scene = bpy.context.scene
scene.render.resolution_x, scene.render.resolution_y = report['output_pixels']
scene.render.resolution_percentage = 100
scene.render.fps = report['fps']
scene.render.fps_base = 1.0
scene.frame_start = 1
scene.frame_end = len(frames)
scene.render.use_sequencer = True
scene.render.use_compositing = False
scene.render.use_stamp = False
scene.render.dither_intensity = 0
scene.render.threads_mode = 'FIXED'
scene.render.threads = 8
scene.render.image_settings.file_format = 'FFMPEG'
scene.render.ffmpeg.format = 'WEBM' if use_vp9 else 'MPEG4'
scene.render.ffmpeg.codec = 'WEBM' if use_vp9 else 'H264'
scene.render.ffmpeg.use_lossless_output = use_vp9
scene.render.ffmpeg.constant_rate_factor = 'PERC_LOSSLESS'
scene.render.ffmpeg.ffmpeg_preset = 'GOOD'
scene.render.ffmpeg.gopsize = report['fps']
scene.render.ffmpeg.audio_codec = 'NONE'
scene.render.filepath = str(output)
scene.display_settings.display_device = 'sRGB'
scene.view_settings.view_transform = 'Standard'
scene.view_settings.look = 'None'
scene.view_settings.exposure = 0
scene.view_settings.gamma = 1
scene.view_settings.use_curve_mapping = False
# Godot already tone-mapped these PNGs. Do not apply AgX/Filmic a second time.
scene.sequencer_colorspace_settings.name = 'sRGB'
editor = scene.sequence_editor_create()
strip = editor.strips.new_image('Verified native frames', str(paths[0]), channel=1, frame_start=1, fit_method='ORIGINAL')
for path in paths[1:]:
    assert path.parent == paths[0].parent
    strip.elements.append(path.name)
strip.colorspace_settings.name = 'sRGB'
strip.blend_type = 'REPLACE'
assert strip.frame_final_duration == len(frames)
start = time.monotonic()
bpy.ops.render.render(animation=True)
assert output.stat().st_size > 1000
encoded = {
    'passed': True,
    'source_sha256': report['source_sha256'],
    'sequence_sha256': hashlib.sha256(json.dumps([f['sha256'] for f in frames], separators=(',', ':')).encode()).hexdigest(),
    'blender_version': bpy.app.version_string,
    'output': str(output),
    'file': output.name,
    'mime_type': 'video/webm' if use_vp9 else 'video/mp4',
    'output_sha256': hashlib.sha256(output.read_bytes()).hexdigest(),
    'bytes': output.stat().st_size,
    'frames': len(frames),
    'fps': report['fps'],
    'output_pixels': report['output_pixels'],
    'duration_seconds': len(frames) / report['fps'],
    'encode_seconds': time.monotonic() - start,
    'input_stage_seconds': stage_seconds,
    'raw_format': report.get('raw_format', 'png'),
    'codec': ('VP9 / WebM' if use_vp9 else 'H264 / MP4') + ' / PERC_LOSSLESS',
    'codec_reason': 'Preserve odd native dimensions' if use_vp9 else 'Even native dimensions',
    'colour': {'display': scene.display_settings.display_device, 'view': scene.view_settings.view_transform,
               'look': scene.view_settings.look, 'sequencer': scene.sequencer_colorspace_settings.name,
               'input': strip.colorspace_settings.name, 'exposure': scene.view_settings.exposure, 'gamma': scene.view_settings.gamma},
    'acceptance': 'Encoding only. Decode/pixel/playback checks are separate; nominal FPS is not native real-time performance.',
}
(directory / 'motion.encode.json').write_text(json.dumps(encoded, indent=2), encoding='utf8')
print('AIDC encoded ' + json.dumps({key: encoded[key] for key in ('passed', 'output', 'frames', 'encode_seconds')}))
