# AIDC Studio

**Open-source software for designing and validating AI data centres.** Plan compute and storage racks, connect their network, power and cooling systems, and estimate how the design will handle a workload. AIDC Studio runs in a browser or as an Electron desktop app.

[한국어](README.ko.md) · [Download](https://github.com/haanjack/AIDC-Studio/releases/latest) · [What's new](#whats-new) · [User guide](docs/guides/USER-MANUAL.md)

https://github.com/user-attachments/assets/184e4c14-863f-4956-9ba7-ff6df1844ae7

The demo shows several rack designs and follows one hall from 3D layout through inference, power and cooling studies.

**Watch by topic:** [Full workflow](https://github.com/haanjack/AIDC-Studio/blob/main/docs/media/demo-workflow-en.mp4) · [Workload simulation](https://github.com/haanjack/AIDC-Studio/blob/main/docs/media/demo-workload-en.mp4) · [Airflow](https://github.com/haanjack/AIDC-Studio/blob/main/docs/media/demo-airflow-en.mp4) · [Coolant path and a CDU outage](https://github.com/haanjack/AIDC-Studio/blob/main/docs/media/demo-liquid-cooling-en.mp4) · [What-if](https://github.com/haanjack/AIDC-Studio/blob/main/docs/media/demo-what-if-en.mp4)

## What you can do

| Task | What to check |
| --- | --- |
| **Plan the cluster and site** | Build repeatable scalable units (SUs) from compute, CPU and storage racks, network equipment and cooling. Mix SU types in a hall and connect them to the equipment rooms and outdoor plant that serve it. |
| **Review the layout and network** | Preview rack rows and aisles before applying the layout. Inspect equipment and clearance in 2D and 3D. Check network rails and planes, cable routes and reach, and IPv4/IPv6 address plans. |
| **Size inference, training and storage** | Compare estimated inference throughput and latency with targets, review suggested prefill and decode server counts, and estimate training time. Simulate checkpoint traffic and KV cache offload to see where storage or network capacity limits the design. |
| **Study cooling and rehearse operations** | Use a workload schedule to calculate hourly power demand and heat balance. Inspect airflow and coolant flow in 3D. Simulate a cooling distribution unit (CDU) shutdown and compare available GPUs and job wait times through recovery. |
| **Prepare project deliverables** | Search equipment and cables in the catalogue and find downloads in the documents workspace. Export BOMs, rack schedules, drawings, cable CSVs and 3D models from the same design. |

Compare options with the simulated results and check the chosen design against project-specific engineering requirements before construction or procurement. [Storage scenarios](docs/guides/USER-MANUAL-FEATURES.md#storage-network-scenarios) · [CDU rehearsal](docs/guides/USER-MANUAL.md#rehearse-a-cdu-outage)

| Air temperature (0.2 m CFD-lite grid) | Liquid cooling hydraulics |
| --- | --- |
| [![Air temperature slice showing the warmer aisle between two rack rows](docs/images/product-cfd.jpg)](docs/images/product-cfd.jpg) | [![Rack and CDU piping coloured by calculated coolant flow rate](docs/images/product-liquid-hydraulics.jpg)](docs/images/product-liquid-hydraulics.jpg) |

## Try a reference project

Open **Tutorial** on Home to work through a two-rack GPU cluster. Choose **Example project** to try other layouts and scales, including AMD Instinct and Helios, NVIDIA DGX and NVL72, a Rubin–Groq hall, and Tenstorrent Blackhole. The reference guide lists the vendor specifications and planning assumptions for each sample. [Cluster references](docs/guides/CLUSTER-REFERENCES.ko.md)

## What's new

**v0.1.13** Helios shared-header examples size cooling zones from rack heat and flow demand. The layout, hydraulic study and CDU outage rehearsal use the same zone and standby assignments. The 3D view shows flow on shared headers and adds white interior lighting to Helios racks. [Release notes](https://github.com/haanjack/AIDC-Studio/releases/tag/v0.1.13) · [Release history](https://github.com/haanjack/AIDC-Studio/releases)

## Install and run

### Download for Linux and Windows x86-64

| Edition | Run it |
| --- | --- |
| [Linux desktop tar.gz](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.13/aidc-studio-0.1.13-desktop-linux64.tar.gz) | Extract and run `aidc-studio-desktop/aidc-studio`. Electron and Node.js are included. |
| [Linux server tar.gz](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.13/aidc-studio-0.1.13-server-linux64.tar.gz) | With Node.js 24 installed, extract and run `sh start.sh` from `aidc-studio`. Open `http://localhost:8787`. |
| [Windows desktop installer](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.13/aidc-studio-0.1.13-desktop-win64-setup.exe) | Run the installer and open **AIDC Studio Desktop** from the Start menu. |
| [Windows server installer](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.13/aidc-studio-0.1.13-server-win64-setup.exe) | Install Node.js 24, then open **AIDC Studio Server** from the Start menu to start the browser-based edition. |

The release also includes Windows portable ZIPs and checksums. Check for a newer version in **Settings → About**. [Latest release](https://github.com/haanjack/AIDC-Studio/releases/latest) · [Package instructions](tools/release/README-RELEASE.md)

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

Catalogue entries distinguish public specifications, announced values and planning estimates. The asset credits list sources and licences for individual models and textures. Benchmark records list the source and test conditions used for workload estimates. [Asset credits](apps/web/public/assets/CREDITS.json) · [Trademark notices](TRADEMARKS.md) · [Benchmark sources](docs/INFERENCE-BENCHMARKS.md)

## Licence

[Apache License 2.0](LICENSE) · [NOTICE](NOTICE) · [Third-party notices](THIRD_PARTY_NOTICES.md)

Copyright 2026 haanjack
