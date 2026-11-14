import json
import copy
from pathlib import Path
import struct
import tempfile
import unittest
from asset_contract import read_glb, review_recipe, to_blender, validate_camera, camera_basis, light_basis, lighting_recipe, linear_rgb, snapshot_glb


class AssetContractTests(unittest.TestCase):
    def test_render_input_survives_replacement_of_latest_export(self):
        with tempfile.TemporaryDirectory() as folder:
            source = Path(folder) / 'latest.glb'
            source.write_bytes(b'first-export')
            snapshot, digest = snapshot_glb(source, Path(folder) / 'inputs')
            source.write_bytes(b'second-export')
            self.assertEqual(snapshot.read_bytes(), b'first-export')
            self.assertEqual(snapshot.stem, digest)
            second, second_digest = snapshot_glb(source, Path(folder) / 'inputs')
            self.assertNotEqual(digest, second_digest)
            self.assertNotEqual(snapshot, second)
            snapshot.write_bytes(b'corrupt')
            source.write_bytes(b'first-export')
            with self.assertRaises(ValueError):
                snapshot_glb(source, Path(folder) / 'inputs')

    def test_actual_glb_container_length_is_checked(self):
        payload = json.dumps({'asset': {'version': '2.0'}}).encode()
        payload += b' ' * (-len(payload) % 4)
        data = struct.pack('<IIIII', 0x46546c67, 2, 20 + len(payload), len(payload), 0x4e4f534a) + payload
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'test.glb'
            path.write_bytes(data)
            self.assertEqual(read_glb(path)['asset']['version'], '2.0')
            path.write_bytes(data[:-1])
            with self.assertRaises(ValueError):
                read_glb(path)

    def test_camera_and_axes_preserve_actual_eye_height(self):
        self.assertEqual(to_blender([-2.8, 1.65, -4.2]), (-2.8, 4.2, 1.65))
        with self.assertRaises(ValueError):
            validate_camera({'position': [0, 0, 0], 'target': [0, 0, 0], 'verticalFovDeg': 46})
        with self.assertRaises(ValueError):
            validate_camera({'position': [0, float('nan'), 1], 'target': [0, 0, 0], 'verticalFovDeg': 46})
        self.assertIsNone(review_recipe({'nodes': []}))

    def test_top_down_camera_retains_up_and_validates_clipping(self):
        camera = {'position': [0, 8, 0], 'target': [0, 0, 0], 'up': [0, 0, -1], 'verticalFovDeg': 46, 'nearM': .1, 'farM': 100}
        self.assertEqual(camera_basis(camera), ((1, 0, 0), (0, 1, 0), (0, 0, 1)))
        for patch in [{'up': [0, 1, 0]}, {'nearM': 0}, {'farM': .05}, {'farM': float('inf')}]:
            with self.assertRaises(ValueError):
                validate_camera({**camera, **patch})

    def test_lighting_uses_one_valid_embedded_rig_and_keeps_legacy_downward_sources(self):
        light = {'position': [1, 3, .5], 'target': [1, 1, -.8], 'color': '#eaf1ff', 'cyclesPowerW': 35, 'widthM': .8, 'depthM': .1}
        rig = {'schema': 'aidc.lighting-rig/1', 'lights': [light]}
        def gltf(value):
            return {'nodes': [{'extras': {'aidcLighting': value}}]}
        self.assertIsNone(lighting_recipe({'nodes': []}))
        self.assertEqual(lighting_recipe(gltf(rig)), rig)
        legacy = copy.deepcopy(rig)
        del legacy['lights'][0]['target']
        self.assertEqual(lighting_recipe(gltf(legacy)), legacy)
        for patch in [{'target': light['position']}, {'target': [0, float('nan'), 1]}, {'cyclesPowerW': -1}, {'widthM': 0}, {'color': 'blue'}]:
            with self.assertRaises(ValueError):
                lighting_recipe(gltf({**rig, 'lights': [{**light, **patch}]}))
        with self.assertRaises(ValueError):
            lighting_recipe({'nodes': gltf(rig)['nodes'] * 2})
        self.assertEqual(linear_rgb('#ffffff'), (1, 1, 1))
        self.assertAlmostEqual(linear_rgb('#808080')[0], .2158605)

    def test_long_fixture_axis_survives_y_up_conversion_and_light_roll(self):
        light = {'position': [1, 3, 0], 'target': [1, 0, 0], 'up': [-1, 0, 0]}
        self.assertEqual(light_basis(light), ((0, -1, 0), (1, 0, 0), (0, 0, 1)))
        with self.assertRaises(ValueError):
            light_basis({**light, 'up': [0, -1, 0]})


if __name__ == '__main__':
    unittest.main()
