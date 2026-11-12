import json
from pathlib import Path
import struct
import tempfile
import unittest
from asset_contract import read_glb, review_recipe, to_blender, validate_camera


class AssetContractTests(unittest.TestCase):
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


if __name__ == '__main__':
    unittest.main()
