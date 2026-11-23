# AIDC Studio

**An open-source design simulator for AI data centres.** Lay out GPU clusters, connect their power, cooling and network systems, and see how the design holds up under a workload. AIDC Studio runs in a browser or as an Electron desktop app.

[한국어](README.ko.md) · [Download v0.1.5](https://github.com/haanjack/AIDC-Studio/releases/tag/v0.1.5-r3) · [What's new](#whats-new-in-015) · [User guide](docs/guides/USER-MANUAL.md)

https://github.com/user-attachments/assets/184e4c14-863f-4956-9ba7-ff6df1844ae7

The demo compares AMD Instinct MI355X, AMD Helios, NVIDIA DGX B300, GB300 NVL72 and Vera Rubin NVL72 at a fixed camera angle. It follows an AMD Instinct MI355X hall from a 512-GPU layout through DeepSeek-R1 inference, power and heat balance, coolant flow, and 0.2 m CFD-lite temperature slices and airflow tracers.

| Air temperature (0.2 m CFD-lite grid) | Liquid cooling hydraulics |
| --- | --- |
| [![An air temperature slice through the MI355X hall, with the hottest region between the rack rows](docs/images/product-cfd.jpg)](docs/images/product-cfd.jpg) | [![The MI355X rack and CDU piping coloured by calculated coolant flow rate](docs/images/product-liquid-hydraulics.jpg)](docs/images/product-liquid-hydraulics.jpg) |

## What you can design

| Workspace | What you can do |
| --- | --- |
| **Cluster and site** | Combine compute, CPU and storage racks with network and cooling equipment in repeatable scalable units (SUs). Mix SU types in one hall, assign facility assets to their systems, and lay out halls, equipment rooms and outdoor plant. |
| **Rack layout and 3D** | Generate rack rows with hot and cold aisles. Check the proposed changes before applying them, then inspect the same rack in the 2D plan and 3D view. Manual moves check hall boundaries, keep-outs and equipment overlaps. |
| **Workloads and infrastructure** | Compare estimated inference throughput and latency with your targets, or estimate training time. Review matching benchmarks or enter your own measurements. Use a workload schedule to calculate hourly electrical demand and heat balance, and inspect room airflow and coolant flow in 3D. |
| **Network and delivery** | Examine rail and plane assignments, cable routes, link reach and IPv4/IPv6 plans. Export BOMs, rack schedules, drawings, cable CSVs and 3D models from the same project. |

The models are for feasibility studies and design coordination. Simulation results and catalogue estimates need project-specific engineering checks before construction or procurement.

## Try a reference project

| Sample family | Examples to open |
| --- | --- |
| AMD Instinct MI355X | 8 to 8,192 GPUs, with eight 8-GPU servers per liquid-cooled rack in the default full-rack configuration |
| AMD Helios MI455X | 5 MW for 12 compute racks and 20 MW for 48 compute racks. AMD–Arista network studies cover 6,912, 31,104 and 129,024 GPUs. |
| NVIDIA | DGX SuperPOD references and NVL72 rack-scale examples, including GB200, GB300 and Vera Rubin |
| NVIDIA Vera Rubin NVL72 + Groq 3 LPX | 288 Rubin GPUs and 512 Groq LPUs in one hall, with CPU and storage racks. Workload estimates cover Rubin GPU inference. |
| Tenstorrent | Blackhole Galaxy Rev C with an 8×16 torus |

Choose **Example project** on the home screen. The Helios power figures are facility supply allowances. The guides list the vendor inputs and planning assumptions behind each sample. [Cluster references](docs/guides/CLUSTER-REFERENCES.ko.md) · [AMD sample guide](docs/guides/AMD-GPU-SAMPLES.ko.md)

## What's new in 0.1.5

- **Workload targets.** Compare estimated request rate, time to first token and time per output token with your targets. Benchmarks for the selected model and installed accelerator appear first. Open a benchmark to see its source and test conditions before applying it.
- **Layout review.** Preview proposed rack rows in 3D before applying the change. The review identifies issues in the current hall and tells you if the proposal would break a connection in another hall.
- **Read cooling results in 3D.** The temperature slice shows smooth transitions across the hot aisle. Open the airflow study from the layers menu, or restore stopped CDUs and rerun the liquid cooling calculation.

## Get started

### Download for Linux and Windows x86-64

| Edition | Run it |
| --- | --- |
| [Linux desktop tar.gz](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.5-r3/aidc-studio-0.1.5-desktop-linux64.tar.gz) | Extract and run `aidc-studio-desktop/aidc-studio`. Electron and Node.js are included. |
| [Linux server tar.gz](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.5-r3/aidc-studio-0.1.5-server-linux64.tar.gz) | With Node.js 24 installed, extract and run `sh start.sh` from `aidc-studio`. Open `http://localhost:8787`. |
| [Windows desktop installer](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.5-r3/aidc-studio-0.1.5-desktop-win64-setup.exe) | Run the installer and open **AIDC Studio Desktop** from the Start menu. |
| [Windows server installer](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.5-r3/aidc-studio-0.1.5-server-win64-setup.exe) | Install Node.js 24, then open **AIDC Studio Server** from the Start menu to start the browser-based edition. |

The release also includes portable ZIPs and checksums. See the package instructions for installation and data locations. [Release downloads](https://github.com/haanjack/AIDC-Studio/releases/tag/v0.1.5-r3) · [Package instructions](tools/release/README-RELEASE.md)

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

Catalogue entries distinguish public specifications, announced values and planning estimates. Most 2D and 3D assets were created for AIDC Studio. The reference GB300 rack uses a web model derived from NVIDIA’s SimReady OpenUSD geometry. Custom switch layouts use the installed rack slots. The Vertiv XDU2300 CDU uses a manufacturer SimReady exterior adapted under CC BY 4.0. The XDU2300 connects the hall piping to the manufacturer’s top flanges, and the hydraulic study uses Vertiv’s published dual-pump operating point. [Asset credits](apps/web/public/assets/CREDITS.json) · [Trademark notices](TRADEMARKS.md)

[NVIDIA’s Omniverse facility design article](https://blogs.nvidia.com/blog/omniverse-dsx-blueprint/) is a visual reference for the engine guides. [SemiAnalysis InferenceX](https://inferencex.semianalysis.com/) provides benchmark provenance. Model matching and estimation are independent work. [InferenceX benchmark repository](https://github.com/SemiAnalysisAI/InferenceX)

## Licence

[Apache License 2.0](LICENSE) · [NOTICE](NOTICE) · [Third-party notices](THIRD_PARTY_NOTICES.md)

Copyright 2026 haanjack
