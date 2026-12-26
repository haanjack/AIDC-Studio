# AIDC Studio

**Plan an AI data centre and test how it will run.** Place racks, connect power, cooling and networks, then run a workload against the design. AIDC Studio is open source and runs in a browser or as a desktop app.

[한국어](README.ko.md) · [Download](https://github.com/haanjack/AIDC-Studio/releases/latest) · [What's new](#whats-new) · [User guide](docs/guides/USER-MANUAL.md)

[![AIDC Studio tour — a 1,008 GPU AMD Helios hall with 14 compute racks and shared coolant headers](docs/images/aidc-studio-hall.jpg)](https://haanjack.github.io/AIDC-Studio-Media/videos/studio-tour.mp4?v=pd-power-slo)

**[Studio tour · 3:47](https://haanjack.github.io/AIDC-Studio-Media/videos/studio-tour.mp4?v=pd-power-slo)**

Inspect the three- and fourteen-rack Helios pods. Compare DeepSeek-R1 serving configurations under the same latency targets, then scale from two to 32 SUs of 32 hosts each. Replay network faults on the four-SU, 1,024-GPU design.

[MI355X and Helios scale examples · 0:35](https://haanjack.github.io/AIDC-Studio-Media/videos/scale-en.mp4?v=mi3xx-su32) · [Example project files](examples/architecture/)

## Explore by task

Select a preview to play the video. All demos are silent. The tour, workload and power, port tracing, network topology, cable and NIC failure, and what-if videos include English captions.

| Design question | Demo |
| --- | --- |
| **How does an SU fit in the hall?**<br><br>Choose GPU, CPU and storage racks, switches and cooling for one SU. Calculate and apply a layout, zoom in on two rows and inspect the aisle in 3D. Trace the cables from the overhead tray into the Helios rack, then inspect the ports on the management rack. | [![Cable trays and rack entry points above a Helios row](docs/media/planning.webp)](https://haanjack.github.io/AIDC-Studio-Media/videos/planning.mp4?v=mi3xx-su32)<br>[SU design and data hall layout · 1:40](https://haanjack.github.io/AIDC-Studio-Media/videos/planning.mp4?v=mi3xx-su32) |
| **Where does this port lead?**<br><br>Select port be3 on host N8 in an MI355X rack. Trace the same 400 Gb/s optical cable to port P4 on leaf U19 in the Rail 3 diagram. Follow a management cable from the server through the overhead tray to the switch, then check bandwidth demand. | [![Server ports and network links in an MI355X rack](docs/media/network.webp)](https://haanjack.github.io/AIDC-Studio-Media/videos/network.mp4?v=mi3xx-su32)<br>[Ports, cables and traffic · 1:09](https://haanjack.github.io/AIDC-Studio-Media/videos/network.mp4?v=mi3xx-su32) |
| **How are the SUs wired?**<br><br>Four MI355X SUs share ten spines. Inspect the ports inside one SU on Rail 0, then take a leaf offline and restore it. | [![Video preview](docs/media/rail-topology.webp)](https://haanjack.github.io/AIDC-Studio-Media/videos/rail-topology-en.mp4?v=mi3xx-su32)<br>[Network topology · 0:36](https://haanjack.github.io/AIDC-Studio-Media/videos/rail-topology-en.mp4?v=mi3xx-su32) |
| **What does a cable or NIC failure do to training?**<br><br>Replay training at 30× on four MI355X SUs with 1,024 GPUs. Inject and recover cable and NIC faults. | [![Video preview](docs/media/network-fault-replay-en.webp)](https://haanjack.github.io/AIDC-Studio-Media/videos/network-fault-replay-en.mp4?v=mi3xx-su32)<br>[Cable and NIC failures · 0:21](https://haanjack.github.io/AIDC-Studio-Media/videos/network-fault-replay-en.mp4?v=mi3xx-su32) |
| **How do Prefill and Decode affect throughput and power?**<br><br>Start with the interactivity–throughput curve for DeepSeek-R1 on 96 MI355X GPUs. Compare output throughput, mean IT power and energy per million tokens across P/D splits. With latency targets fixed, tuning P/D replicas cuts mean IT power by 15.5% at the same output rate. Under the same 140 kW IT peak limit, maximum output rises by 34.4% in the simulation. The demo ends with an hourly facility power study. | [![Hourly IT and cooling power demand](docs/media/workload-power.webp)](https://haanjack.github.io/AIDC-Studio-Media/videos/workload-power.mp4?v=pd-power-slo)<br>[Workloads and power · 1:02](https://haanjack.github.io/AIDC-Studio-Media/videos/workload-power.mp4?v=pd-power-slo) |
| **Does coolant reach every rack?**<br><br>Inspect the Helios headers, then select a cooling distribution unit (CDU) port in the MI355X study. Read its direction, pipe and calculated flow, review rack temperatures and follow the air through the hall. [Routing checks](docs/guides/TCS-ROUTING.md) | [![Shared headers, calculated coolant flow and air temperature](docs/media/cooling.webp)](https://haanjack.github.io/AIDC-Studio-Media/videos/cooling.mp4)<br>[Liquid cooling and airflow · 1:08](https://haanjack.github.io/AIDC-Studio-Media/videos/cooling.mp4) |
| **What changes when the hall grows from 512 to 1,024 GPUs?**<br><br>Compare cooling in two and four SUs. Taking a leaf offline drops Rail 0 uplink capacity from 60.8 to 45.6 Tb/s. | [![Video preview](docs/media/what-if.webp)](https://haanjack.github.io/AIDC-Studio-Media/videos/what-if.mp4?v=mi3xx-su32)<br>[What-if studies · 1:13](https://haanjack.github.io/AIDC-Studio-Media/videos/what-if.mp4?v=mi3xx-su32) |

The figures are model estimates for planning. Verify the selected design against site and equipment requirements before procurement or installation. [Download the videos](https://github.com/haanjack/AIDC-Studio-Media) · [Storage scenarios](docs/guides/USER-MANUAL-FEATURES.md#storage-network-scenarios) · [CDU rehearsal](docs/guides/USER-MANUAL.md#rehearse-a-cdu-outage)

## Try a reference project

Choose **Tutorial** on Home to build a two-rack GPU cluster. **Example project** includes AMD Instinct and Helios, NVIDIA DGX and NVL72, Rubin–Groq and Tenstorrent Blackhole configurations. [Cluster references](docs/guides/CLUSTER-REFERENCES.ko.md) list the source specifications and planning assumptions.

Export bills of materials, cable schedules, drawings and 3D models from the same project in **Documents**.

## What's new

**v0.1.20** Set aisle widths and inspect tray entries, rack wiring and management ports in 3D. In a DeepSeek-R1 inference study, compare output throughput, IT power and energy per million tokens across Prefill/Decode splits. Replay the workload to see where requests queue and how many tokens the system produces. [Release notes](https://github.com/haanjack/AIDC-Studio/releases/tag/v0.1.20) · [Release history](https://github.com/haanjack/AIDC-Studio/releases)

## Install and run

### Download for Linux, Windows and macOS

| Edition | Run it |
| --- | --- |
| [Linux desktop tar.gz](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.20/aidc-studio-0.1.20-desktop-linux64.tar.gz) | Extract and run `aidc-studio-desktop/aidc-studio`. Electron and Node.js are included. |
| [Linux server tar.gz](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.20/aidc-studio-0.1.20-server-linux64.tar.gz) | With Node.js 24 installed, extract and run `sh start.sh` from `aidc-studio`. Open `http://localhost:8787`. |
| [Windows desktop installer](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.20/aidc-studio-0.1.20-desktop-win64-setup.exe) | Run the installer and open **AIDC Studio Desktop** from the Start menu. |
| [Windows server installer](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.20/aidc-studio-0.1.20-server-win64-setup.exe) | Install Node.js 24, then open **AIDC Studio Server** from the Start menu to start the browser-based edition. |
| macOS desktop ZIP: [Apple silicon](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.20/aidc-studio-0.1.20-desktop-macos-arm64.zip) · [Intel](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.20/aidc-studio-0.1.20-desktop-macos-x64.zip) | On macOS 13 or later, extract the ZIP and move **AIDC Studio.app** to Applications. See [first-launch instructions](tools/release/README-RELEASE.md#macos--desktop-and-server). |
| [macOS server tar.gz](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.20/aidc-studio-0.1.20-server-macos.tar.gz) | With Node.js 24 installed, extract and run `sh start.sh` from `aidc-studio`. |

Windows portable ZIPs are also available. GitHub lists a SHA-256 digest for each package. Check for a newer version in **Settings → About**. [Latest release](https://github.com/haanjack/AIDC-Studio/releases/latest) · [Package instructions](tools/release/README-RELEASE.md)

### Run from source

Use Node.js 24.

```sh
npm ci
npm run build
npm run server
```

Open `http://localhost:8787`. To allow other computers on your network to connect, run `npm run server:remote -- --port 9000` and open `http://<server-IP>:9000` from the other computer. Internet routing and HTTPS are configured separately. [Server and remote access guide](docs/guides/SERVER.ko.md)

For development, run `npm run server` and `npm run dev` in separate terminals, then open `http://localhost:5173`. For a containerised installation, run `docker compose up --build`. For native packages, run `npm run release -- --platform linux`.

For a source build, use **Preferences → ChatGPT · Claude** to give a desktop client read-only access to a design and its results. For the in-app assistant, choose **Preferences → AI connection → Find Ollama models**. [Local AI and MCP setup](docs/guides/USER-MANUAL-FEATURES.md#local-mcp)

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
