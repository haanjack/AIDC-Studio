# AIDC Studio

**Plan an AI data centre and test how it will run.** Place racks, connect power, cooling and networks, then run a workload against the design. AIDC Studio is open source and runs in a browser or as a desktop app.

[한국어](README.ko.md) · [Download](https://github.com/haanjack/AIDC-Studio/releases/latest) · [What's new](#whats-new) · [User guide](docs/guides/USER-MANUAL.md)

[![AIDC Studio tour — a 1,008 GPU AMD Helios hall with 14 compute racks and shared coolant headers](docs/images/aidc-studio-hall.jpg)](https://cdn.jsdelivr.net/gh/haanjack/AIDC-Studio@92232efede0af49c41fc5c11ce9a6493950c5eb1/docs/media/studio-tour.mp4)

**[Studio tour · 3:10](https://cdn.jsdelivr.net/gh/haanjack/AIDC-Studio@92232efede0af49c41fc5c11ce9a6493950c5eb1/docs/media/studio-tour.mp4)**

Start with one AMD Helios rack and configure a scalable unit (SU). Move from the floor plan into the hall and follow the cables from the overhead trays to the rack fronts. A separate AMD Instinct MI355X study shows inference on 512 GPUs, airflow, power demand and a CDU outage. Expand to two SUs with 1,024 GPUs, trace a port on Rail 0 and watch training throughput change as a cable and a NIC fail and recover.

## Explore by task

Select a preview to play the video. All demos are silent. The tour, port tracing, network topology, cable and NIC failure, and what-if videos include English captions.

| Design question | Demo |
| --- | --- |
| **How does an SU fit in the hall?**<br><br>Choose GPU, CPU and storage racks, switches and cooling for one SU. Calculate and apply a layout, zoom in on a pair of rows and inspect the aisle and cable trays in 3D. | [![Helios rack configuration, floor plan and 3D aisle view](docs/media/planning.webp)](https://cdn.jsdelivr.net/gh/haanjack/AIDC-Studio@92232efede0af49c41fc5c11ce9a6493950c5eb1/docs/media/planning.mp4)<br>[SU design and data hall layout · 1:30](https://cdn.jsdelivr.net/gh/haanjack/AIDC-Studio@92232efede0af49c41fc5c11ce9a6493950c5eb1/docs/media/planning.mp4) |
| **Where does this port lead?**<br><br>Select port be3 on host N8 in 3D. Trace the same 400 Gb/s optical cable to port P4 on leaf U19 in the Rail 3 diagram. Follow a management cable from the server through the overhead tray to the switch, then check bandwidth demand. | [![Front cable bundles, server ports and the route to a switch](docs/media/network.webp)](https://cdn.jsdelivr.net/gh/haanjack/AIDC-Studio@92232efede0af49c41fc5c11ce9a6493950c5eb1/docs/media/network.mp4)<br>[Ports, cables and traffic · 1:09](https://cdn.jsdelivr.net/gh/haanjack/AIDC-Studio@92232efede0af49c41fc5c11ce9a6493950c5eb1/docs/media/network.mp4) |
| **How are the SUs wired and how do they communicate?**<br><br>Double-click a host group to see the wiring inside an SU. Isolate Rail 0 to see its two leaves serve 32 hosts each, then trace an alternate path between SUs after a shared spine fails. Check port counts and uplink capacity as you replace a leaf during 30× training replay. | [![Connections between 64 hosts, 16 leaves and ten shared spines with a leaf port map](docs/media/rail-topology.webp)](https://cdn.jsdelivr.net/gh/haanjack/AIDC-Studio@92232efede0af49c41fc5c11ce9a6493950c5eb1/docs/media/rail-topology-en.mp4)<br>[Network topology · 1:04](https://cdn.jsdelivr.net/gh/haanjack/AIDC-Studio@92232efede0af49c41fc5c11ce9a6493950c5eb1/docs/media/rail-topology-en.mp4) |
| **What does a cable or NIC failure do to a training run?**<br><br>Replay training on two MI355X SUs. Cut a 400 Gb/s cable on Rail 0, then take a NIC on Rail 1 offline. Follow the available bandwidth on each rail and estimated training throughput as you restore each connection. | [![Training replay with both Rail 0 and Rail 1 affected by outages](docs/media/network-fault-replay-en.webp)](https://cdn.jsdelivr.net/gh/haanjack/AIDC-Studio@e2681fcb918e58010c282d522df826bde04b0ac6/docs/media/network-fault-replay-en.mp4)<br>[Cable and NIC failures · 0:21](https://cdn.jsdelivr.net/gh/haanjack/AIDC-Studio@e2681fcb918e58010c282d522df826bde04b0ac6/docs/media/network-fault-replay-en.mp4) |
| **How much power does the workload need?**<br><br>See why the model misses its latency targets even when it serves the requested traffic. Replay the IT power trace and explore a separate hourly facility study, including cooling demand. | [![Hourly IT and cooling power demand](docs/media/workload-power.webp)](https://cdn.jsdelivr.net/gh/haanjack/AIDC-Studio@92232efede0af49c41fc5c11ce9a6493950c5eb1/docs/media/workload-power.mp4)<br>[Workloads and power · 0:53](https://cdn.jsdelivr.net/gh/haanjack/AIDC-Studio@92232efede0af49c41fc5c11ce9a6493950c5eb1/docs/media/workload-power.mp4) |
| **Does coolant reach every rack?**<br><br>Inspect the Helios headers, then select a cooling distribution unit (CDU) port in the MI355X study. Read its direction, pipe and calculated flow, review rack temperatures and follow the air through the hall. [Routing checks](docs/guides/TCS-ROUTING.md) | [![Shared headers, calculated coolant flow and air temperature](docs/media/cooling.webp)](https://cdn.jsdelivr.net/gh/haanjack/AIDC-Studio@4048c947b4e81a6d5e32b8be50a7ccc5973e4c0e/docs/media/cooling.mp4)<br>[Liquid cooling and airflow · 1:08](https://cdn.jsdelivr.net/gh/haanjack/AIDC-Studio@4048c947b4e81a6d5e32b8be50a7ccc5973e4c0e/docs/media/cooling.mp4) |
| **What changes when a second SU is added or a device goes offline?**<br><br>Compare one 512-GPU MI355X SU with two identical SUs under the same conditions. Follow the supply and return headers to the last liquid-cooled racks in each SU. Rehearse a CDU outage, then take spine U41 offline. Total uplink capacity drops from 486.4 to 437.6 Tb/s and a path through U31 remains available. | [![Two 512-GPU SUs with separate cooling circuits](docs/media/what-if.webp)](https://cdn.jsdelivr.net/gh/haanjack/AIDC-Studio@92232efede0af49c41fc5c11ce9a6493950c5eb1/docs/media/what-if.mp4)<br>[What-if studies · 1:13](https://cdn.jsdelivr.net/gh/haanjack/AIDC-Studio@92232efede0af49c41fc5c11ce9a6493950c5eb1/docs/media/what-if.mp4) |

The figures are model estimates for planning. Verify the selected design against site and equipment requirements before procurement or installation. [Download the videos](docs/media/) · [Storage scenarios](docs/guides/USER-MANUAL-FEATURES.md#storage-network-scenarios) · [CDU rehearsal](docs/guides/USER-MANUAL.md#rehearse-a-cdu-outage)

## Try a reference project

Choose **Tutorial** on Home to build a two-rack GPU cluster. **Example project** includes AMD Instinct and Helios, NVIDIA DGX and NVL72, Rubin–Groq and Tenstorrent Blackhole configurations. [Cluster references](docs/guides/CLUSTER-REFERENCES.ko.md) list the source specifications and planning assumptions.

Export bills of materials, cable schedules, drawings and 3D models from the same project in **Documents**.

## What's new

**v0.1.19** Cut and restore individual cables or NICs during workload replay. Compare rail bandwidth, estimated step time and training throughput as faults overlap. At 30×, the dashboard shows a rolling average and the topology stays steady. [Release notes](https://github.com/haanjack/AIDC-Studio/releases/tag/v0.1.19) · [Release history](https://github.com/haanjack/AIDC-Studio/releases)

## Install and run

### Download for Linux, Windows and macOS

| Edition | Run it |
| --- | --- |
| [Linux desktop tar.gz](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.19/aidc-studio-0.1.19-desktop-linux64.tar.gz) | Extract and run `aidc-studio-desktop/aidc-studio`. Electron and Node.js are included. |
| [Linux server tar.gz](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.19/aidc-studio-0.1.19-server-linux64.tar.gz) | With Node.js 24 installed, extract and run `sh start.sh` from `aidc-studio`. Open `http://localhost:8787`. |
| [Windows desktop installer](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.19/aidc-studio-0.1.19-desktop-win64-setup.exe) | Run the installer and open **AIDC Studio Desktop** from the Start menu. |
| [Windows server installer](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.19/aidc-studio-0.1.19-server-win64-setup.exe) | Install Node.js 24, then open **AIDC Studio Server** from the Start menu to start the browser-based edition. |
| macOS desktop ZIP: [Apple silicon](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.19/aidc-studio-0.1.19-desktop-macos-arm64.zip) · [Intel](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.19/aidc-studio-0.1.19-desktop-macos-x64.zip) | On macOS 13 or later, extract the ZIP and move **AIDC Studio.app** to Applications. See [first-launch instructions](tools/release/README-RELEASE.md#macos--desktop-and-server). |
| [macOS server tar.gz](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.19/aidc-studio-0.1.19-server-macos.tar.gz) | With Node.js 24 installed, extract and run `sh start.sh` from `aidc-studio`. |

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
