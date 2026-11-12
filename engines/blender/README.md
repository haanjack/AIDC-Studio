# AIDC asset review in Blender

Blender authors and reviews assets and renders final images. The AIDC browser and an optional
Unreal runtime handle interactive editing and simulation displays. They use the same geometry;
Blender is not embedded as a browser game engine.

1. Open `/asset-lab.html` from the running web application, or **Settings → 3D graphics → Open asset review scene**.
2. Select **Presentation**, inspect the aisle, server and tray views, then export the GLB.
3. Import the GLB in Blender with **File → Import → glTF 2.0**. Units are metres, with standard glTF Y-up axes.
   Normal maps, packed roughness/metalness maps, physical ventilation holes and tray rungs travel with the file.
4. For a repeatable Cycles render, run:

   ```sh
   blender --background --python engines/blender/render_asset.py -- \
     --input /path/reference-aisle.glb --output /path/aisle.png \
     --blend /path/aisle.blend --samples 128 --view aisle
   ```

   On macOS, the executable is normally `/Applications/Blender.app/Contents/MacOS/Blender`.
   `auto` attempts Metal on Mac and supported GPU backends on other systems. `--device cpu` explicitly
   uses CPU rendering. This does not promise equal performance across devices.

The script adds a camera and a small, repeatable lighting rig. It writes a new scene and does not
edit the input GLB. Test on Blender 4.5 LTS or later. Runtime rendering still needs validation in Blender;
Python syntax checks alone do not validate its API or the resulting image.

The reference assets are generic, original visualizations. They are not manufacturer CAD, exact installed
cable counts, measured surface scans or CFD meshes. Fine details have an explicit geometry budget. The
browser preview uses raster rendering, not Cycles or RTX path tracing. A visually convincing result is
separate from an engineering validation result.
