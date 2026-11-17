# AIDC Studio

**An AI data centre design simulator.** Build a model of equipment layout, power, cooling, networking, and workloads, then change the design assumptions to compare estimated performance and cost. AIDC Studio supports NVIDIA, AMD, and NPU platforms and generates drawings, bills of materials, schedules, and design reports from the model.

The application provides a web editor and an Electron desktop shell with a separate native Godot 3D window. Rendering runs locally without GPU streaming infrastructure. It does not require vendor asset packs. All published 2D and 3D assets are original, generic parametric representations built from public dimensions.

> AIDC Studio supports early planning, option comparison, and design coordination. Its CFD-lite, power, network, cost, and schedule models do not replace final engineering analysis, authority review, or vendor-certified design.

## Product tour

<p align="center">
  <img src="docs/images/overview-3d.png" alt="AIDC Studio project overview beside the coordinated 3D data-hall model" width="100%">
</p>
<p align="center"><sub>Project KPIs, validation, equipment, and the coordinated hall model remain visible in one workspace.</sub></p>

<table>
  <tr>
    <td width="50%"><img src="docs/images/cooling-airflow.png" alt="Cooling design panel with supply, hot-air rise, and return-path overlays"></td>
    <td width="50%"><img src="docs/images/engineering-drawings.png" alt="Generated engineering drawing-set index and printable sheet preview"></td>
  </tr>
  <tr>
    <td align="center"><sub>Explicit supply and return-air design paths, ready to compare with CFD-lite results.</sub></td>
    <td align="center"><sub>Coordinated drawing sets with plans, sections, elevations, isometrics, and system diagrams.</sub></td>
  </tr>
</table>

## What it does

- Builds a site and server-hall model from utility, space, floor-loading, environmental, and availability constraints.
- Converts workload demand into accelerator, deployment-unit, IT-power, cooling, fabric, and floor-space requirements.
- Generates layouts from standard-based templates and registered compute platforms, then fits or right-sizes the hall around the resulting equipment.
- Supports EIA, OCP Open Rack V3, ORW, rack-scale, RCU, and custom deployment-unit patterns.
- Compares NVIDIA, AMD, and alternative accelerators without treating a vendor reference unit as a universal design unit.
- Sizes power and cooling systems, evaluates redundancy and failure scenarios, and visualises physical service paths in 2D and 3D.
- Generates deterministic IPv4/IPv6 plans, rail-oriented fabric maps, cable schedules, switch inventories, and NOS configurations.
- Runs a browser/Node CFD-lite solver with containment, ceiling-return-plenum, direct room-return, in-row, RDHx, and liquid-to-air comparison cases.
- Produces coordinated plans, sections, elevations, MEP isometrics, one-lines, rack elevations, reports, BOMs, schedules, acceptance-test kits, and deployment bundles.
- Exports JSON, OpenUSD, glTF, Godot, and Unreal integration packages.
- Uses shared server sockets and internal side managers for rack patching in project and native views.

## Documentation

- Workflow walkthrough · [English](docs/guides/USER-MANUAL.md) · [한국어](docs/guides/USER-MANUAL.ko.md)
- Feature guide · [English](docs/guides/USER-MANUAL-FEATURES.md) · [한국어](docs/guides/USER-MANUAL-FEATURES.ko.md)
- Reference · [English](docs/guides/USER-MANUAL-REFERENCE.md) · [한국어](docs/guides/USER-MANUAL-REFERENCE.ko.md)
- [Product guide](docs/PRODUCT.md) — users, workflow, capabilities, modelling boundaries, and deliverables
- [Architecture](docs/ARCHITECTURE.md) — domain model, engines, geometry, UI/server structure, and design principles
- [Standalone distribution](docs/STANDALONE.md) — single-binary packaging recommendation
- [Inference benchmarks](docs/INFERENCE-BENCHMARKS.md) — InferenceX integration, matching rules, calibration boundaries, and prefix-cache semantics
- [Export schema](packages/core/src/export/SCHEMA.md)
- [Thermal solver](packages/thermal/README.md)
- [Asset pipeline](tools/asset-pipeline/README.md)
- [High-fidelity views and thermal experiments (Korean)](docs/guides/HIGH-FIDELITY.ko.md)
- [Server replacement and scoped graphics checks (Korean)](docs/guides/GRAPHICS-VALIDATION.ko.md)
- [Licence](LICENSE) · [Notice](NOTICE) · [Third-party notices](THIRD_PARTY_NOTICES.md) · [Trademarks](TRADEMARKS.md)

## Repository layout

```text
packages/core         Domain model, catalogs, layout generators, analysis engines,
                      documents, drawings, deployment bundles, and exporters
packages/thermal      Browser Web Worker / Node.js airflow and thermal solver
apps/web              React + Three.js application with coordinated 2D/3D views
apps/server           Fastify API for storage, analysis, exports, thermal jobs,
                      collaboration, and static application serving
tools/asset-pipeline  Original parametric USD/GLB model and thumbnail generation
tools/licenses        Dependency notices and publication-boundary auditing
engines/godot         Godot 4 layout viewer
engines/unreal        Unreal Engine 5 Python importer
```

## Core workflow

1. **Select standards and platforms** — Choose a standards profile, deployment-unit template, compatible compute platform, containment, CDU, room-cooling equipment, and network fabric.
2. **Define the site** — Enter climate, power cost, carbon factors, utility feeders, energisation dates, hall envelopes, floor loading, IT-power budgets, and expansion strategy.
3. **Generate and fit the layout** — Place compute and service rows, cooling equipment, electrical rooms, reservations, trays, busways, pipes, and network cores. Fit or right-size the hall in both directions.
4. **Model workloads against the placed cluster** — The dominant placed accelerator supplies the physical HBM, usable-memory limit, scale-up domain, compute and bandwidth envelope. Estimate training or inference throughput, communication overhead, MFU, goodput, duration, replica demand and power profile. Inference first derives a memory-fit TP floor from weight and one-sequence KV residency, then uses request rate to size replica count. Replicas support TP/PP/EP/CP, explicit shared or orthogonal TP/EP worker mapping, and independent prefill/decode pools for P/D disaggregation. InferenceX measurements can be reviewed as a current-cluster interactivity/throughput Pareto sweep before a compatible point is applied as calibration.
5. **Analyse infrastructure** — Review capacity, redundancy, power paths, cooling balance, CFD-lite results, cable reach, rail utilisation, IP allocation, validation findings, and one-click remedies.
6. **Plan delivery** — Evaluate BOM, CAPEX/OPEX/TCO, procurement lead times, installation waves, commissioning, and the critical path.
7. **Issue deliverables** — Generate reports, drawings, rack plans, cable/IP schedules, NOS configurations, test packs, and model exports.

The default UI is cluster-first: platform and deployment units → site → layout → workload simulation. A separate workload-to-GPU/DU resize what-if remains available for greenfield demand-first studies; it creates a proposal and does not silently replace the placed hardware basis.

## Application settings

Open **Settings** in the top bar (default: Ctrl/Cmd + comma). General preferences—screen language, appearance, and collaboration display name—are stored in this browser. Project settings control output language and drawing units; they travel with the project. AI connection settings apply to everyone using the same server. **Settings → About** contains the application version, licence, bundled open-source notices (view/download), asset credits, and trademark and standards notices.

**Settings → Keyboard shortcuts** lets you record a new combination, unassign a command, or restore defaults. It covers application commands, viewport modes, 2D tools, 3D movement, and drawing-sheet navigation. Conflicting combinations are rejected within overlapping scopes. Custom bindings are saved in this browser, and the help sheet displays the active bindings. Esc, Tab, measurement confirmation, Space-drag panning, drawing-tree arrows, and the Shift movement modifier keep their standard roles.

## Key modelling concepts

### Catalog, compute platform, template, and deployment unit

- A **catalog item** describes a reusable component or system class with dimensions, capacity, power, cooling, cost, provenance, and standards metadata.
- A **compute platform** describes the deployable server or rack-scale compute system.
- A **layout template** defines physical interfaces and eligible compute slots. It lists only platforms registered as compatible with those slots.
- A **deployment unit (DU)** is the generated, project-specific group of compute and support equipment placed in a hall.
- A vendor **scalable unit (SU)** or reference architecture remains a vendor-specific planning unit. It is not assumed to be interchangeable across vendors.

### Standards-based design

Projects can use standard profiles based on EIA and OCP interfaces. The standards registry records identifiers, revisions, public sources, status, and applicability without copying standards documents. Parameter checks cover rack mechanics, rack power, liquid and air cooling, networking, and facility prerequisites. These checks are design aids, not certification.

### Shared geometry

The 3D viewer, interactive 2D views, drawing sheets, clash/wall audits, and exporters derive from the same hall primitives. Plans, sections, elevations, busways, cable trays, power paths, containment, penetrations, and TCS pipes therefore remain coordinated as the layout changes.

### Network and IP planning

The network model supports scale-up and scale-out fabrics, rail-optimised and conventional topologies, per-port cable schedules, tray-aware length estimation, load-balancing efficiency, measured calibration, and selectable training or inference traffic scenarios. Inference evaluation combines the GPU racks placed in the layout with prefill/decode TP/PP/EP/CP topology and P/D KV-cache transfer demand to expose tier bottlenecks. The IP planner produces IPv4 and IPv6 addressing, ASN allocation, subnet utilisation, device/NIC assignments, overlap checks, and printable/CSV outputs.

### Cooling and CFD-lite

Cooling analysis combines liquid and air heat balance, CDU/CRAH/chiller sizing, pPUE/WUE, containment, and a lightweight 3D solver. The selected hot-air return path is explicit:

- **Common ceiling return plenum:** HAC exhaust rises into the shared plenum and enters each CRAH through a top return riser.
- **Direct room-top return:** the ceiling plenum is excluded and CRAHs draw from the upper room.

The 3D airflow overlay shows design intent before a simulation and combines it with CFD particles after a run. Final mechanical design must be checked with project-specific engineering and higher-fidelity CFD where required.

### Drawings and documents

The drawing set includes an index and legend, site key plan, coordinated floor and overhead-services plans, enlarged DU plans, transverse and longitudinal sections, containment elevations, MEP pipe isometrics, row schematics, rack elevations, and hall power one-lines. Output supports English/Korean content and metric or ft-in units.

## Quick start

Requirements:

- Node.js 20 or later; Node.js 24 is recommended.
- Python 3.10 or later only when regenerating parametric assets.

```bash
npm install

# Development: API server on 8787 and web app on 5173 with /api proxying
npm run server          # terminal 1
npm run dev             # terminal 2 -> http://localhost:5173

# Single-server operation
npm run build
npm run server          # -> http://localhost:8787
```

Servers bind to `127.0.0.1` by default. To allow other computers to connect:

```bash
npm run server:remote                     # built web + API -> http://<server-IP>:8787
npm run server:remote -- --port 9000       # custom port
# For frontend development: keep `npm run server` running in another terminal.
npm run dev:remote                        # web + /api proxy -> http://<server-IP>:5173
```

Use `npm run server -- --help` for options. `--host` / `--port` override `HOST` / `PORT`;
`--remote` selects `0.0.0.0`, and an explicit `--host` takes precedence over it.
Remote mode enables network listening; internet access also requires a reachable server and router/firewall
or reverse-proxy configuration. It does not create a public URL or HTTPS endpoint.
한국어 실행 안내: [서버 실행과 원격 접속](docs/guides/SERVER.ko.md).

Optional asset regeneration:

```bash
python3 -m venv tools/asset-pipeline/.venv      # Windows: py -m venv tools/asset-pipeline/.venv
tools/asset-pipeline/.venv/bin/pip install -r tools/asset-pipeline/requirements.txt      # Windows: tools/asset-pipeline/.venv/Scripts/pip
npm run assets                                  # picks the venv python via tools/asset-pipeline/run.mjs
```

Docker uses a two-stage build and installs only production server dependencies in the runtime image:

```bash
docker compose up --build   # -> http://localhost:8787
# Allow connections to the host's network interfaces (Linux/macOS shell)
AIDC_BIND_HOST=0.0.0.0 docker compose up --build -d
```

Native release packages (no Docker on the target host) are built with `npm run release`:

```bash
npm run release                                    # Windows + Linux, server + desktop
npm run release -- --platform win                   # Windows server ZIP + desktop portable ZIP
npm run release -- --platform linux                 # Linux server + desktop tar.gz
npm run release -- --platform win --require-installers  # Windows host with Inno Setup: also require both setup.exe files
npm run release -- --platform win --edition desktop # Windows desktop only
```

| artifact | install |
|---|---|
| `aidc-studio-<version>-desktop-win64-setup.exe` | **Electron desktop app — fully standalone (no Node.js needed)**: Inno Setup installer with Start Menu / Desktop icons |
| `aidc-studio-<version>-desktop-win64-portable.zip` | desktop app, portable — extract and run `AIDC Studio.exe` |
| `aidc-studio-<version>-desktop-linux64.tar.gz` | desktop app for Linux — extract, run `aidc-studio-desktop/aidc-studio` |
| `aidc-studio-<version>-setup-win64.exe` | server edition, Inno Setup installer: Start Menu / Desktop icons, *Apps & features* entry, uninstaller (data kept). Requires Node.js 24 (checked by the installer). |
| `aidc-studio-<version>-win64.zip` | server edition, portable — extract, run `start.bat` |
| `aidc-studio-<version>-linux64.tar.gz` | server edition — extract, `sh install.sh` — application-menu icon + `aidc-studio` command, data in `~/.local/share/aidc-studio` |

The desktop edition wraps the same payload in an Electron shell (one window, no browser UI, server log +
projects in the user data folder). The server-edition launchers open the app in its own window (Chromium app
mode; the web app is an installable PWA) next to the server console. Each archive carries the prebuilt web
app, the precompiled server (plain ESM JavaScript, no build tools) and the production dependencies — the same
layout as the container image. Building the installers needs [Inno Setup 6](https://jrsoftware.org/isinfo.php)
(`winget install JRSoftware.InnoSetup`) and the desktop edition needs `@electron/packager` (devDependency);
Portable Windows ZIPs can also be built on Linux. Installers require a Windows host with Inno Setup; `--require-installers` fails if the compiler is missing. The desktop build requires `@electron/packager`. The **Windows release** GitHub Actions workflow builds both editions, checks their packaged servers on Windows, and tests the desktop installer. See `tools/release/README-RELEASE.md`.

## Verification

```bash
npm test
npm run typecheck
npm run build
node tools/licenses/check-publication.mjs
```

The publication audit prevents private project data, research captures, local dependencies, and vendor-derived source assets from entering the published file set.

## Local LLM assistant

The assistant uses the glossary, page help, current-screen context, and a compact analysis summary. It works with an OpenAI-compatible local endpoint such as vLLM and falls back to deterministic glossary answers when no model is available. It has no tools and cannot modify a project.

```bash
vllm serve <model-id> \
  --host 127.0.0.1 --port 8001 \
  --max-model-len 32768 --gpu-memory-utilization 0.85

LLM_BASE_URL=http://127.0.0.1:8001/v1 \
LLM_MODEL=<model-id> \
PORT=8787 npm run server
```

| Variable | Purpose |
|---|---|
| `LLM_BASE_URL` | OpenAI-compatible base URL ending in `/v1` |
| `LLM_MODEL` | Model ID; when empty, the first result from `GET /v1/models` is used |
| `LLM_API_KEY` | Optional bearer token, retained by the server |
| `AIDC_SHARED_SECRET` | Optional secret required for LAN API requests except `/api/health` |

Project text is treated as untrusted context. Page context is sent only when **Include current screen** is enabled, and the UI warns before using an endpoint outside loopback or the local network.

## Collaboration

The built-in collaboration model is intended for a small trusted LAN and does not provide user accounts or role-based access control.

- Per-project advisory edit lock with a 120-second TTL and 40-second heartbeat
- Named and automatic versions, with the most recent 50 retained
- KPI and equipment comparison between versions
- Conflict-copy preservation for stale `If-Match` saves
- Shareable project/page/hall links
- Optional `AIDC_SHARED_SECRET` for the API

## Third-party content and provenance

- Vendor names and public specifications are used to identify compatible products. Values are tagged as `public-spec`, `announced`, `derived`, `estimate`, or `unverified` as applicable.
- Inference benchmark data and run provenance are credited to [SemiAnalysis InferenceX](https://inferencex.semianalysis.com/) and its [public benchmark repository](https://github.com/SemiAnalysisAI/InferenceX). AIDC Studio's condition matching, interpolation and held-out error analysis are independent derived work and are not endorsed by SemiAnalysis; live benchmark rows are not bundled in this repository.
- Product names and trademarks belong to their respective owners. AIDC Studio is not affiliated with or endorsed by them. See [TRADEMARKS.md](TRADEMARKS.md).
- Published 3D models, USD files, thumbnails, and textures under `apps/web/public/assets` were created for AIDC Studio. The credited sky environment map is derived from [Poly Haven](https://polyhaven.com/a/autumn_field_puresky) content released under CC0 1.0; exact attribution is in `apps/web/public/assets/CREDITS.json`.
- The repository contains no vendor-supplied 3D models, CFD data, logos, product photographs, HMI graphics, slides, manuals, or videos.
- Research notes under `docs/research/`, legal-audit working papers under `docs/legal/`, live project data under `data/`, and private source assets under `assets/` are excluded by `.gitignore`.
- Dependency copyrights and licence texts are collected in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and the web application's bundled notice file.

## Licence

AIDC Studio is distributed under the [Apache License 2.0](LICENSE). You may use, modify and redistribute it, including commercially. Redistribution must retain the copyright, patent, trademark and attribution notices, carry the [NOTICE](NOTICE) file, and state any changes you made to the files. The licence includes an express patent grant that terminates if you bring a patent claim against the project. The software is provided “as is,” without warranty. The licence does not grant rights to the AIDC Studio name or logo; see [TRADEMARKS.md](TRADEMARKS.md).

Copyright 2026 haanjack
