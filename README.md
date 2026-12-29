# AIDC Studio

**Plan an AI data centre and test how it will run.** Place racks, connect power, cooling and networks, then run a workload against the design. AIDC Studio is a source-available desktop app.

[한국어](README.ko.md) · [Download](https://github.com/haanjack/AIDC-Studio/releases/latest) · [What's new](#whats-new) · [User guide](docs/guides/USER-MANUAL.md)

[![AIDC Studio tour — a 1,008 GPU AMD Helios hall with 14 compute racks and shared coolant headers](docs/images/aidc-studio-hall.jpg)](https://haanjack.github.io/en/aidc-studio/?video=studio-tour)

**[Studio tour · 3:12](https://haanjack.github.io/en/aidc-studio/?video=studio-tour)**

Start with Helios rack placement, compare DeepSeek-R1 inference and power on MI355X, and inspect CFD sections. Expand from two to 32 SUs of 32 hosts each, replay network faults on four SUs and review local MCP settings.

[MI355X and Helios scale examples · 0:43](https://haanjack.github.io/en/aidc-studio/?video=scale) · [Example project files](examples/architecture/)

## Explore by task

Select a preview to open the video player on the project page. The tour and eight demos are silent with English captions.

| Design question | Demo |
| --- | --- |
| **How does an SU fit in the hall?**<br><br>Preview the floor plan and distinguish per-SU equipment from shared racks. Follow rack installation, then inspect the aisle and front cabling in 3D. | [![Cable trays and rack entry points above a Helios row](docs/media/planning.webp)](https://haanjack.github.io/en/aidc-studio/?video=planning)<br>[SU design and data hall layout · 0:58](https://haanjack.github.io/en/aidc-studio/?video=planning) |
| **Where does this port lead?**<br><br>Select port be3 on host N8 in an MI355X rack. Trace the same 400 Gb/s optical cable to port P4 on leaf U19 in the Rail 3 diagram. Inspect the management ports and isolate a rail to check the switch path. | [![Server ports and network links in an MI355X rack](docs/media/network.webp)](https://haanjack.github.io/en/aidc-studio/?video=network)<br>[Ports, cables and traffic · 1:00](https://haanjack.github.io/en/aidc-studio/?video=network) |
| **How are the SUs wired?**<br><br>Four MI355X SUs share ten spines. Inspect the ports inside one SU on Rail 0, then take a shared spine offline and restore it. | [![Video preview](docs/media/rail-topology.webp)](https://haanjack.github.io/en/aidc-studio/?video=rail-topology)<br>[Network topology · 0:27](https://haanjack.github.io/en/aidc-studio/?video=rail-topology) |
| **What does a cable or NIC failure do to training?**<br><br>Replay training at 30× on four MI355X SUs with 1,024 GPUs. Inject and recover cable and NIC faults. | [![Video preview](docs/media/network-fault-replay-en.webp)](https://haanjack.github.io/en/aidc-studio/?video=network-fault-replay)<br>[Cable and NIC failures · 0:20](https://haanjack.github.io/en/aidc-studio/?video=network-fault-replay) |
| **How do Prefill and Decode affect throughput and power?**<br><br>Start with the interactivity–throughput curve for DeepSeek-R1 on 96 MI355X GPUs. Compare output throughput, mean IT power and energy per million tokens across P/D splits. With latency targets fixed, tuning P/D replicas cuts mean IT power by 15.5% at the same output rate. Under the same 140 kW IT peak limit, maximum output rises by 34.4% in the simulation. The demo ends with an hourly facility power study. | [![Mean IT power under matched output on MI355X](docs/media/workload-power.webp)](https://haanjack.github.io/en/aidc-studio/?video=workload-power)<br>[Workloads and power · 0:43](https://haanjack.github.io/en/aidc-studio/?video=workload-power) |
| **Does coolant reach every rack?**<br><br>Inspect the Helios headers, then select a cooling distribution unit (CDU) port in the MI355X study. Read its direction, pipe and calculated flow, review rack temperatures and follow the air through the hall. [Routing checks](docs/guides/TCS-ROUTING.md) | [![Shared headers, calculated coolant flow and air temperature](docs/media/cooling.webp)](https://haanjack.github.io/en/aidc-studio/?video=cooling)<br>[Liquid cooling and airflow · 1:03](https://haanjack.github.io/en/aidc-studio/?video=cooling) |
| **What happens during a spine or CDU outage?**<br><br>One spine outage reduces Rail 0 capacity from 60.8 to 54.4 Tb/s on four SUs. In a separate two-SU simulation, available GPUs drop from 512 to 256 before the CDU recovers. | [![Video preview](docs/media/what-if.webp)](https://haanjack.github.io/en/aidc-studio/?video=what-if)<br>[Spine and CDU outages · 0:41](https://haanjack.github.io/en/aidc-studio/?video=what-if) |

The figures are model estimates for planning. Verify the selected design against site and equipment requirements before procurement or installation. [Download the videos](https://github.com/haanjack/AIDC-Studio-Media) · [Storage scenarios](docs/guides/USER-MANUAL-FEATURES.md#storage-network-scenarios) · [CDU rehearsal](docs/guides/USER-MANUAL.md#rehearse-a-cdu-outage)

## Try a reference project

Choose **Tutorial** on Home to build a two-rack GPU cluster. **Example project** includes AMD Instinct and Helios, NVIDIA DGX and NVL72, Rubin–Groq and Tenstorrent Blackhole configurations. [Cluster references](docs/guides/CLUSTER-REFERENCES.ko.md) list the source specifications and planning assumptions.

Export bills of materials, cable schedules, drawings and 3D models from the same project in **Documents**.

## What's new

**v0.1.22** This release adopts [Apache 2.0-NC](LICENSE). ChatGPT and Claude Desktop remain supported for read-only access to designs and simulation results. [Release notes](https://github.com/haanjack/AIDC-Studio/releases/tag/v0.1.22) · [Release history](https://github.com/haanjack/AIDC-Studio/releases)

## Install and run

### Download for Linux, Windows and macOS

| Edition | Run it |
| --- | --- |
| [Linux desktop tar.gz](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.22/aidc-studio-0.1.22-desktop-linux64.tar.gz) | Extract and run `aidc-studio-desktop/aidc-studio`. Electron and Node.js are included. |
| [Windows desktop installer](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.22/aidc-studio-0.1.22-desktop-win64-setup.exe) | Run the installer and open **AIDC Studio Desktop** from the Start menu. |
| [Windows portable ZIP](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.22/aidc-studio-0.1.22-desktop-win64-portable.zip) | Extract the entire folder and run `AIDC Studio.exe`. |
| macOS desktop ZIP: [Apple silicon](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.22/aidc-studio-0.1.22-desktop-macos-arm64.zip) · [Intel](https://github.com/haanjack/AIDC-Studio/releases/download/v0.1.22/aidc-studio-0.1.22-desktop-macos-x64.zip) | On macOS 13 or later, extract the ZIP and move **AIDC Studio.app** to Applications. See [first-launch instructions](tools/release/README-RELEASE.md#macos--desktop). |

Windows portable ZIPs are also available. GitHub lists a SHA-256 digest for each package. Check for a newer version in **Settings → About**. [Latest release](https://github.com/haanjack/AIDC-Studio/releases/latest) · [Package instructions](tools/release/README-RELEASE.md)

### Share a project file

Save the design as project JSON in **Documents and export**. Send the file to your reviewer, who can select **Create a copy from a file…** on the home screen. Each copy evolves independently. Include a date and revision number when returning a reviewed design.

### Local development

Install Node.js 24, run the following commands and open `http://localhost:8787`.

```sh
npm ci
npm run build
npm run server
```

AIDC Studio supports ChatGPT desktop and Claude Desktop. Open **Preferences → MCP sharing**, select a duration and click **Share read-only**. Choose your client and copy its connection settings. For the in-app assistant, choose **Preferences → AI connection → Find Ollama models**. [Local AI and MCP setup](docs/guides/USER-MANUAL-FEATURES.md#local-mcp)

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

[Apache 2.0-NC](LICENSE) makes the source available under specific restrictions. Section 10 excludes Anthropic and related parties and prohibits knowingly providing the work to them. Independent users may choose their own tools for their own non-Anthropic purposes. Earlier releases retain their original terms. Third-party components and separately licensed assets retain their own licenses.

[Apache 2.0-NC](LICENSE) · [NOTICE](NOTICE) · [Third-party notices](THIRD_PARTY_NOTICES.md)

Copyright 2026 haanjack
