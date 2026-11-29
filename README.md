# AIDC Studio

**An open-source design simulator for AI data centres.** Lay out GPU racks and connect their power, cooling and network systems. Add a workload to estimate how much capacity the design needs and how it might perform. Open AIDC Studio in a browser or use the Electron desktop app.

[한국어](README.ko.md) · [Download v0.1.10](https://github.com/haanjack/AIDC-Studio/releases/tag/v0.1.10) · [What's new](#whats-new-in-0110) · [User guide](docs/guides/USER-MANUAL.md)

[![CDU rehearsal in AIDC Studio showing GPU availability, coolant return temperature and job wait times](docs/images/v0.1.8-rehearsal-en.png)](docs/media/v0.1.8-walkthrough-en.mp4)

The walkthrough follows a GB300 rack search, a cable CSV download, and a CDU outage. The final screen compares job waits with and without the outage. [Watch the v0.1.8 walkthrough](docs/media/v0.1.8-walkthrough-en.mp4)

The layout demo compares AMD Instinct MI355X, AMD Helios, NVIDIA DGX B300, GB300 NVL72 and Vera Rubin NVL72 from the same camera angle. It follows a 512-GPU AMD Instinct MI355X hall through DeepSeek-R1 inference, power and heat balance, coolant flow, and 0.2 m CFD-lite temperature slices and airflow tracers. [Watch the layout and cooling demo](https://github.com/user-attachments/assets/184e4c14-863f-4956-9ba7-ff6df1844ae7)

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
| AMD Helios MI455X | Single-rack and AMD–Arista network examples, up to 129,024 GPUs |
| NVIDIA | DGX SuperPOD references and NVL72 rack-scale examples, including GB200, GB300 and Vera Rubin |
| NVIDIA Vera Rubin NVL72 + Groq 3 LPX | 288 Rubin GPUs and 512 Groq LPUs in one hall, with CPU and storage racks. Workload estimates cover Rubin GPU inference. |
| Tenstorrent | Blackhole Galaxy Rev C with an 8×16 torus |

Open **Tutorial** on Home for a guided MI355X exercise, or select **Example project** to choose a design and scale. [Cluster references](docs/guides/CLUSTER-REFERENCES.ko.md) · [AMD sample guide](docs/guides/AMD-GPU-SAMPLES.ko.md)

## What's new in 0.1.10

- **Find the right control.** Select **Show on screen** in an assistant answer to open the relevant page or settings tab and highlight the area. The app also offers this guidance from its built-in help.
- **Model connections.** Settings can test answer generation before you save a connection. API keys are tied to their endpoint, and sharing project context with another machine requires confirmation for that project and connection.

### What's new in 0.1.9

- **Prefill and decode sizing.** Compare the smallest estimated configuration with the effect of adding one node. Apply the replica counts from the workload results.
- **Project overview.** See accelerator, rack, power and storage totals. Open a validation finding to review the relevant equipment or workload.

### What's new in 0.1.8

- **Maintenance rehearsal.** Choose a CDU and an outage duration. Follow rack return temperatures and available GPUs through recovery, then check how long each job waits. [Run the example](docs/guides/USER-MANUAL.md#rehearse-a-cdu-outage)
- **Search.** Enter `GB-300 NVIDIA` in **Catalog** or `400G DAC` on the **Cables** tab. In **Documents**, search for `cable CSV` to find the download. The cost BOM has its own item search.
- **Workload and acceptance checks.** Review inference placement and measurement history, estimate training bandwidth and storage, and import acceptance results into the project.
- **Updates.** Open **Settings → About** to see the installed version and look for a newer package for your edition.

## Get started

### Download for Linux and Windows x86-64

| Edition | Run it |
| --- | --- |
| [Linux desktop tar.gz](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.10/aidc-studio-0.1.10-desktop-linux64.tar.gz) | Extract and run `aidc-studio-desktop/aidc-studio`. Electron and Node.js are included. |
| [Linux server tar.gz](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.10/aidc-studio-0.1.10-server-linux64.tar.gz) | With Node.js 24 installed, extract and run `sh start.sh` from `aidc-studio`. Open `http://localhost:8787`. |
| [Windows desktop installer](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.10/aidc-studio-0.1.10-desktop-win64-setup.exe) | Run the installer and open **AIDC Studio Desktop** from the Start menu. |
| [Windows server installer](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.10/aidc-studio-0.1.10-server-win64-setup.exe) | Install Node.js 24, then open **AIDC Studio Server** from the Start menu to start the browser-based edition. |

The release also includes portable ZIPs and checksums. See the package instructions for installation and data locations. [Release downloads](https://github.com/haanjack/AIDC-Studio/releases/tag/v0.1.10) · [Package instructions](tools/release/README-RELEASE.md)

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
