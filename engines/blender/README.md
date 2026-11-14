# AIDC asset review in Blender

Blender authors and reviews assets and renders final images. The AIDC browser and an optional
Godot runtime handle interactive editing and simulation displays. They use the same geometry;
Blender is not embedded as a browser game engine.

1. Open `/asset-lab.html` from the running web application, or **Settings → 3D graphics → Open asset review scene**.
2. Select **Presentation**, inspect the aisle, server and tray views, then export the GLB.
3. Import the GLB in Blender with **File → Import → glTF 2.0**. Units are metres, with standard glTF Y-up axes.
   Normal maps, packed roughness/metalness maps, physical ventilation holes and tray rungs travel with the file.
4. For a repeatable Cycles render, run:

   ```sh
   blender --background --python-exit-code 1 --python engines/blender/render_asset.py -- \
     --input /path/reference-aisle.glb --output /path/aisle.png \
     --blend /path/aisle.blend --samples 128
   ```

   On macOS, the executable is normally `/Applications/Blender.app/Contents/MacOS/Blender`.
   `auto` attempts Metal on Mac and supported GPU backends on other systems. `--device cpu` explicitly
   uses CPU rendering. This does not promise equal performance across devices.

The GLB contains an `aidc.review/1` recipe in node extras: the actual inspection camera, vertical FOV,
output pixel dimensions, named views and selected graphics profile. The script reads this recipe by
default. `--view aisle|server|tray|services|basket` selects a named view instead, and `--width` together
with `--height` overrides output size. Camera roll/up and near/far clipping planes are retained.
When `aidc.lighting-rig/1` is present, Cycles uses its actual light positions, targets, dimensions,
optional local up axis (including long-strip roll),
linearized sRGB colours and explicit `cyclesPowerW`. Legacy GLBs without a rig keep the previous
review lights. Godot 4.7.2 uses area lights for the high profile and spot approximations for normal;
the renderer-specific energy values are visual calibration, not photometric equivalence. Normal
project GLBs also carry their fixture-derived rig. The script writes a new scene;
the input GLB remains unchanged. A `.render.json` sidecar records the source SHA256, camera, output
dimensions, resolved camera/light transforms, samples, device backend, Blender version, geometry
counts and actual elapsed time.

Validated on Windows with Blender 4.5.3 LTS / CPU Cycles: a 1785 × 1500, 128-sample reference aisle
render, packed `.blend`, and successful import of normal/ORM materials and physical openings. The
Mac/Metal branch is supported by the script but has not been exercised on Mac hardware here.

For repeatable browser captures and a checked GLB export, run the app and then:

```sh
npm run quality:assets -- --url http://127.0.0.1:5173 --channel chrome
python -m unittest discover -s engines/blender -p test_asset_contract.py
node tools/quality/blender-review.mjs --engine /path/to/blender --handoff /path/to/handoff.json --samples 24
```

Omit `--channel chrome` to use Playwright's installed Chromium (`npx playwright install chromium`).
The browser report includes screenshot hashes, GPU identification and GLB contents. Headless frame
rates are diagnostic only. Output defaults to ignored `_workspace/graphics-review/`.

The reference assets are generic, original visualizations. They are not manufacturer CAD, exact installed
cable counts, measured surface scans or CFD meshes. Fine details have an explicit geometry budget. The
browser preview uses raster rendering, not Cycles or RTX path tracing. A visually convincing result is
separate from an engineering validation result.
