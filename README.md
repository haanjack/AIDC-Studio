# AIDC Studio

**An open-source design simulator for AI data centres.** Lay out GPU clusters, connect their power, cooling and network systems, and see how the design holds up under a workload. AIDC Studio runs in a browser or as an Electron desktop app.

[한국어](README.ko.md) · [Download v0.1.3](https://github.com/haanjack/AIDC-Studio/releases/tag/v0.1.3) · [What’s new](docs/guides/RELEASE-0.1.3.md) · [User guide](docs/guides/USER-MANUAL.md)

[![AIDC Studio showing the MI355X data hall in a split 2D and 3D workspace, with the same rack selected in both views](docs/images/product-3d-workspace.png)](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.3/aidc-studio-0.1.3-deepseek-workflow-captioned.mp4)

[Watch the captioned DeepSeek design workflow (MP4)](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.3/aidc-studio-0.1.3-deepseek-workflow-captioned.mp4) · Compare the fronts of DGX B300, GB300 NVL72, MI355X and Helios racks. Then lay out a 512-GPU MI355X hall, estimate DeepSeek-R1 inference performance, use the workload to calculate power and heat balance, and run a 0.2 m CFD-lite study. [Short cooling demo](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.3/aidc-studio-0.1.3-english-demo.mp4)

| Air temperature (0.2 m CFD-lite grid) | Liquid cooling hydraulics |
| --- | --- |
| [![An air temperature slice through the MI355X hall, with the hottest region between the rack rows](docs/images/product-cfd.jpg)](docs/images/product-cfd.jpg) | [![The MI355X rack and CDU piping coloured by calculated coolant flow rate](docs/images/product-liquid-hydraulics.jpg)](docs/images/product-liquid-hydraulics.jpg) |

## What you can design

| Workspace | What you can do |
| --- | --- |
| **Cluster and site** | Combine compute, CPU and storage racks with network and cooling equipment in repeatable scalable units (SUs). Mix SU types in one hall, assign facility assets to their systems, and lay out halls, equipment rooms and outdoor plant. |
| **Rack layout and 3D** | Generate rack rows with hot and cold aisles, then inspect the layout in the full-window 3D workspace. Open the 2D plan beside it to follow the same rack in both views. Manual moves check hall boundaries, keep-outs and equipment overlaps. |
| **Workloads and infrastructure** | Estimate training and inference performance on the equipment you placed. Use a workload schedule to drive hourly electrical demand and heat balance, then inspect water flow, CDU limits and room airflow in their respective simulations. |
| **Network and delivery** | Examine rail and plane assignments, cable routes, link reach and IPv4/IPv6 plans. Export BOMs, rack schedules, drawings, cable CSVs and 3D models from the same project. |

The models are for feasibility studies and design coordination. Simulation results and catalogue estimates need project-specific engineering checks before construction or procurement.

## Try a reference project

| Sample family | Examples to open |
| --- | --- |
| NVIDIA | DGX SuperPOD references and rack-scale NVL72 configurations |
| AMD Instinct MI355X | 8 to 8,192 GPUs, with eight 8-GPU servers per liquid-cooled rack in the default full-rack configuration |
| AMD Helios MI455X | 5 MW supply for 12 compute racks and 20 MW for 48 compute racks. AMD–Arista network references at 6,912, 31,104 and 129,024 GPUs are also available. |
| Tenstorrent | Blackhole Galaxy Rev C with an 8×16 torus |

Choose **Example project** on the home screen. The Helios power figures are facility supply allowances. The guides list the vendor inputs and planning assumptions behind each sample. [Cluster references](docs/guides/CLUSTER-REFERENCES.ko.md) · [AMD sample guide](docs/guides/AMD-GPU-SAMPLES.ko.md)

## What’s new in 0.1.3

- **A full-window 3D workspace.** Open the plan alongside 3D, inspect a rack without leaving the scene, and use `Esc` to dismiss the layer controls before returning to the editor.
- **Power and cooling tied to the project.** Feed workload demand into hourly power and heat calculations. An unresolved outdoor plant assignment stops flow through the affected circuit and reports the heat that remains.
- **Port-level cable CSVs for large projects.** The server-generated deployment ZIP includes both-end labels. The 129,024-GPU Helios sample exported 2,206,632 cable rows in testing. The export screen shows what the ZIP contains for the current project and connection state.
- **Recent projects and copies.** Reopen a project from the home screen, or save a copy of the one you have open and load it separately.

## Get started

### Download for Linux x86-64

| Edition | Run it |
| --- | --- |
| [Desktop tar.gz](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.3/aidc-studio-0.1.3-desktop-linux64.tar.gz) | Extract and run `aidc-studio-desktop/aidc-studio`. The archive includes Electron and its Node.js runtime. |
| [Server tar.gz](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.3/aidc-studio-0.1.3-linux64.tar.gz) | Install Node.js 24, extract the archive, and run `sh start.sh` from `aidc-studio`. Open `http://localhost:8787`. |

Checksums and platform downloads are on the [release page](https://github.com/haanjack/AIDC-Studio/releases/tag/v0.1.3). See the [package instructions](tools/release/README-RELEASE.md) for installation and data locations.

### Run from source

Use Node.js 24.

```sh
npm ci
npm run build
npm run server
```

Open `http://localhost:8787`. To allow other computers on your network to connect, run `npm run server:remote -- --port 9000` and open `http://<server-IP>:9000` from the other computer. Internet routing and HTTPS are configured separately. [Server and remote access guide](docs/guides/SERVER.ko.md)

For development, run `npm run server` and `npm run dev` in separate terminals, then open `http://localhost:5173`. For a containerised installation, run `docker compose up --build`. For native packages, run `npm run release -- --platform linux`.

## Documentation

- **Learn the workflow** · [User guide](docs/guides/USER-MANUAL.md) · [한국어 사용 설명서](docs/guides/USER-MANUAL.ko.md) · [Feature guide](docs/guides/USER-MANUAL-FEATURES.md) · [Reference](docs/guides/USER-MANUAL-REFERENCE.md)
- **Understand the models** · [Workload benchmarks](docs/INFERENCE-BENCHMARKS.md) · [Liquid cooling](docs/guides/LIQUID-COOLING-MODEL.ko.md) · [Hourly energy and heat balance](docs/guides/ENERGY-THERMAL-STUDY.ko.md)
- **Build or integrate** · [Architecture](docs/ARCHITECTURE.md) · [Export schema](packages/core/src/export/SCHEMA.md) · [Asset pipeline](tools/asset-pipeline/README.md) · [Release packaging](tools/release/README-RELEASE.md)

## Verification

```sh
npm run typecheck
npm test
npm run build
node tools/licenses/check-publication.mjs
```

The release checks exercise both Linux packages after extraction. The publication audit checks that private project data, research captures and private source assets stay outside the published file set.

## Third-party content and provenance

Catalogue entries distinguish public specifications, announced values and planning estimates. The public project uses original, generic 2D and 3D assets. [Asset credits](apps/web/public/assets/CREDITS.json) · [Trademark notices](TRADEMARKS.md)

[NVIDIA’s Omniverse facility design article](https://blogs.nvidia.com/blog/omniverse-dsx-blueprint/) is a visual reference for the engine guides. [SemiAnalysis InferenceX](https://inferencex.semianalysis.com/) provides benchmark provenance. Model matching and estimation are independent work. [InferenceX benchmark repository](https://github.com/SemiAnalysisAI/InferenceX)

## Licence

[Apache License 2.0](LICENSE) · [NOTICE](NOTICE) · [Third-party notices](THIRD_PARTY_NOTICES.md)

Copyright 2026 haanjack
