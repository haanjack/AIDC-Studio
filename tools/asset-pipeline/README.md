# Asset pipeline — generated web assets for AIDC Studio

Builds the web viewer's assets from sources the project owns or that are openly licensed. **No third-party content pack is read**
(the former conversion steps for the NVIDIA reference blueprint content pack — USD model table, CGNS CFD resampling, bundled HDR — were removed on 2026-09-15; see
`docs/research/neutral-N1a.md`). Every shipped file is listed with its licence in `apps/web/public/assets/CREDITS.json`.

## NVIDIA DGX GB300 exterior

`gb300_exterior.py` builds both browser GLBs from the pinned NVIDIA OpenUSD source listed in the asset credits.
Install `moderngl` and `scikit-image` alongside the standard pipeline dependencies. The conversion uses an EGL context.
Pass the folder that contains NVIDIA's `GB300` directory to `--root`.

```sh
python tools/asset-pipeline/gb300_exterior.py --root /path/to/source --models apps/web/public/assets/models
```

The model uses a closed exterior reconstructed from the CAD surfaces. The texture maps carry small connector and grille details.

## Setup

```bash
cd tools/asset-pipeline
python3 -m venv .venv                 # Windows: py -m venv .venv
.venv/bin/pip install -r requirements.txt   # Windows: .venv/Scripts/pip install -r requirements.txt
```

From the repo root `npm run assets` runs `build_all.py` through `run.mjs`, which picks the venv interpreter on any OS.

**Catalog thumbnails.** `build_all.py` runs `render_thumbs.py` by default: headless Chromium (the playwright cache, or an
installed Chrome / Chromium / Edge — `find_chrome()`, override with `CHROME=<path>`) renders each GLB with three.js, and
**Pillow** crops the 512 × 512 PNGs into `thumbs/` and writes the `thumbs` map of `manifest.json`. WebGL runs through
ANGLE's native backend per OS (`headless_gl_flags()`: EGL on Linux, D3D11 on Windows, Metal on macOS); pass `--swiftshader`
for the software rasteriser. Use `--skip-thumbs` on hosts without headless Chromium.

## Build

```bash
# everything
.venv/bin/python build_all.py
# options
.venv/bin/python build_all.py --out ../../apps/web/public/assets \
    [--skip-generic] [--skip-env] [--env-src <autumn_field_puresky_4k.hdr>] [--skip-thumbs] [--three ../../node_modules/three]
# individual steps
.venv/bin/python env_map.py [--src <local 4k .hdr>]            # sky HDRI (downloads from Poly Haven when --src is omitted)
.venv/bin/python render_thumbs.py --three <dir with three.js build/ and examples/>
.venv/bin/python verify_glb.py                                   # reload GLBs, print tris/bbox/centering
.venv/bin/python usd_to_glb.py --root <dir> --config assets.json # generic Z-up USD → GLB converter (settings per asset in JSON)
# generated models (racks by form factor: EIA-310 19-inch, 21-inch OU, wide OU; CDU; CRAH / fan wall): generic_spec.json →
#   generic_usd.py → usd/Generic/<name>.usd(a) → usd_to_glb → models/<name>.glb + <name>_lod1.glb (explicit LOD1, never
#   decimated); catalog dims, size budgets (1 MB / 300 KB) and the occlusion gate (generic_occlusion.py) must pass or the build fails
.venv/bin/python generic_build.py [--out ../../apps/web/public/assets] [--only NAME ...] [--no-gl-check] [--skip-thumbs] [--maps DIR]
.venv/bin/python generic_occlusion.py --files a.glb a_lod1.glb [--gl] [--json OUT] [--maps DIR]
```

`build_all.py` runs `generic_build.py` for every generated model. Shared helpers: `usd_mesh.py` (USD meshes and looks), `occlusion_rays.py` (ray kernel of the gate), `gltf_extras.py` (GLB `asset.extras`).
The scripts import each other by module name; each entry point inserts its own directory into `sys.path`, and the repo-root
`pyrightconfig.json` declares `tools/asset-pipeline` as an execution root with the `.venv`.

## Redistribution allowlist

`manifest.json` `models[]` entries are loaded by the viewer, rendered as catalog thumbnails and packaged into Godot / Unreal export
zips **only** when they carry `"generated": true` and a non-empty `"license"` (`packages/core/src/catalog/assetManifest.ts`,
`apps/web/src/viewer/modelIndex.ts`, `apps/server/src/export-zip.ts`). A GLB dropped into `models/` without such an entry is ignored,
and the catalog item keeps its procedural model / schematic image. `build_all.py` drops non-qualifying entries when it rewrites the
manifest.

## Outputs (`apps/web/public/assets/`)

| file | content | licence / provenance |
|---|---|---|
| `models/generic_*.glb`, `models/generic_*_lod1.glb` | generic parametric models from `generic_spec.json`: racks keyed by form factor + band layout, CDU, CRAH / fan wall | AIDC-authored (project licence) |
| `usd/Generic/<name>.usd`, `.usda` | parametric source USD (Z-up, front +X, `aidc:*` provenance: form-factor tags, pinned standard ids) | AIDC-authored |
| `thumbs/<model>.png` | 512 × 512 3/4-front renders of the generated GLBs | AIDC-rendered |
| `env/sky_1k.hdr` | 1024 × 512 equirect sky | derived from Poly Haven "Autumn Field (Pure Sky)", **CC0-1.0** (below) |
| `fonts/rack-label.typeface.json` | glyph outlines of Noto Sans SemiBold for the 3D viewer's rack captions (printable ASCII + six punctuation marks), read by three's `FontLoader` | derived from **Noto Sans** 2.008, **SIL-OFL-1.1** (below) |
| `manifest.json` | index of the above | — |
| `CREDITS.json` | machine-readable credits: path, source URL, licence, sha256 per asset | — |

### Sky HDRI credit

- Title: **Autumn Field (Pure Sky)** — authors Sergej Majboroda (original), Jarod Guest (sky edits)
- Page: <https://polyhaven.com/a/autumn_field_puresky> · file: <https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/4k/autumn_field_puresky_4k.hdr>
- Licence: **CC0 1.0** (<https://polyhaven.com/license>) — no attribution required; credited anyway
- Source file sha256 `52e13951317a14f74d9c04d687368d702f1c0648b48265f17831310a95eba2e9` (16,984,221 bytes, retrieved 2026-09-15; pinned in `env_map.py`)
- Output `env/sky_1k.hdr` sha256 `17a4d48afa22c6a903f1c33223bfe09d15931198243131637a7e212625b06a21` (1,113,306 bytes)

### Rack caption font

The 3D viewer draws rack captions (`UP · 400G`, `MGMT`, `FAN 1`, the reference rack signs) as glyph outlines, so they stay
sharp at any zoom and export with the model. `rack_label_font.mjs` converts the TrueType file into the `typeface.json`
subset the viewer loads; the copyright notice and the full licence text travel inside the JSON.

- Title: **Noto Sans SemiBold** — Copyright 2015-2021 Google LLC (font name table); Copyright 2018 The Noto Project Authors (licence text)
- Page: <https://github.com/notofonts/noto-fonts/tree/main/hinted/ttf/NotoSans> · licence: **SIL Open Font License 1.1** (<https://openfontlicense.org/>)
- Input: `NotoSans-SemiBold.ttf`, sha256 `87a8b90ece1e89746b544e4e086f85a3710e41485a8078f9be874837dfad45d5` (572,924 bytes, retrieved 2026-12-07)
- Output `fonts/rack-label.typeface.json` sha256 `e1798121e7e0fd3ea4e2f56b0f8ff07ad63f7adf0de5e1b8afb767221d7d851d` (40,695 bytes, 101 glyphs)

```sh
npm install --no-save opentype.js
node tools/asset-pipeline/rack_label_font.mjs NotoSans-SemiBold.ttf --license-file OFL.txt \
  --source-page https://github.com/notofonts/noto-fonts/tree/main/hinted/ttf/NotoSans
```

Then update `path: fonts/rack-label.typeface.json` in `CREDITS.json` with the new `sha256` and `bytes`.

## Conventions

- **GLB**: glTF Y-up, meters, footprint centered at origin in XZ, base at y=0, width along X, depth along Z, **front faces −Z**.
  USD sources are Z-up with the front on USD +X; mapping is `(x, y, z)_gltf = (−y, z, −x)_usd` after centering.

## Wide OU rack (`generic_rack_orw_44ou_dlc`)

Built by the same generator as the other racks; only data differs. Form factor `orw-wide-44ou` in `generic_spec.json`
carries the frame values of the released wide-rack base and design specifications V1.0.0 (2026-04-28, links in `sources.ORW`):
2390 × 1200 × 1219 mm, 48 mm OpenU, 44 OU, 1094.44 mm opening, 150 mm forklift base (no casters), busbar at 802.59 mm
from the datum, 1068 mm containment seal plane, 4700 kg braced payload, 125 kg per shelf set. Every value has a tag
(`standard` / `derived` / `estimate`), and the tags are written into the USD as `aidc:*` attributes. The tray layout
(`rackscale-dlc-orw-44ou`: 18 compute, 9 switch, 8 power, 2 management trays) is a generic configuration, not a vendor
tray arrangement. The finish uses the shared neutral palette. The busbar sits at its datum depth inside the opaque
bulkheads, so it exists in the USD but is not visible in the viewer. The former vendor-shaped wide-rack model and its
spec were retired on 2026-09-15. Its catalog item now maps to this model through `catalogMap`, and its id is unchanged.

## All-flash storage

The catalog includes a generic 2U, 24-bay NVMe node and a 48U cabinet with eight of these nodes mounted from the bottom at U1–U16.
The chassis body measures 445 × 780 × 87 mm. Its 19-inch mounting ears span 482.6 mm. The depth is a planning
estimate informed by the [Dell PowerScale F910](https://www.dell.com/en-us/shop/ipovw/powerscale-f910#techspecs)
and the [Supermicro 2U 24-bay system](https://www.supermicro.com/en/products/system/datasheet/ssg-221e-dn2r24r).
The original model shows two 400G storage sockets, two 100G front-end sockets, a BMC socket and two power supplies.
The stock rack provisions eight front-end links across its eight nodes.

Run `python tools/asset-pipeline/storage_build.py` with the pipeline interpreter to regenerate the GLBs, USD layers,
thumbnails and credits. Keep both standalone USDA files in the same folder when moving the cabinet model.
Project USD exports embed the node once and instance it at each occupied position. The viewer uses the same
node dimensions, port map and drive layout for its detailed rack inspection.
