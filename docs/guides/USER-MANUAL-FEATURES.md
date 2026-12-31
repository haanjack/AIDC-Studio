# Feature guide

## Projects and versions

- **Empty site** starts with one empty hall. Use **Example project** to select a platform and GPU count, then check the rack and server counts and the source for that preset. To try a change in a separate project, use **Save as new project…** in the top bar and select **Save and open copy**. [Cluster reference projects](https://github.com/haanjack/AIDC-Studio/blob/main/docs/guides/CLUSTER-REFERENCES.ko.md)
- For MI355X, **MI3XX Reference** uses one switch through 128 GPUs, one modular chassis for 256–1,024 GPUs and shared spines from 2,048 GPUs. The fault video uses the separate **AMD Instinct MI355X** 400G Rail study. The 216- and 1,008-GPU Helios examples use three and fourteen racks per pod respectively.
- Use **Save project** to store the design. With a server connection, use **Versions** to inspect changes to equipment and design metrics or restore an earlier revision.
- Server-side deletions can be restored from **Recently deleted**. After changing **Storage location**, the server uses the new folder. Move older projects by opening or copying files from their previous location.

## Design review and comparison

- In **Overview**, check accelerator counts, installed racks, IT load and usable storage. Open **Design validation results** to filter findings by severity and jump to the affected area. Select **View workload results** on a finding that refers to a specific workload.
- In **Design comparison**, select saved projects or versions to compare capacity and simulation results. Select a hall in each preview to inspect the corresponding layout.

## Halls, site, and spaces

- Select a hall using the tabs above the workspace. **New hall** creates an empty hall. Use the adjacent menu to rename or duplicate a hall, with or without its equipment.
- In **Site and spaces**, set climate, utility capacity and availability, and electricity and water prices for the project. Set dimensions, floor loading and capacity limits separately for each hall.
- Use **Space design** to draw support spaces such as electrical or mechanical rooms. Use **Facility assets** to place equipment or design envelopes and review imported observations against user-defined ranges.

## Compute and SUs

- In **Compute and SUs**, compare accelerator memory, GPUs per server and cooling requirements. Check the scale-up domain before assigning a workload across servers and racks.
- Choose a server or rack platform, a layout template and the number of scalable units. Each unit groups compute racks and supporting equipment. Send the configuration to **Layout** to review and apply a proposal.
- With **Per SU** set to 0 and **Hall shared** set to 1, all SUs share one rack. For two SUs, raising **Per SU** to 1 gives a **Total** of three racks, two dedicated and one shared. **Save SU definition** leaves installed counts unchanged. Choose **Save SU and place**, calculate the proposal and apply it.
- For liquid-cooled racks, a manual CDU count per SU takes precedence over automatic CDU sizing in the hall. If both are manual, the counts must agree for each layout block. Air-only designs with zero automatically sized CDUs hide the liquid controls.

## Layout and 2D views

- In **Review plan**, check the selected hall's layout inputs. Use **Configure** for quantities, aisles, cooling equipment, switches, and limits. Use **Fit current hall** to search within the existing envelope and budgets.
- Open **Aisle and row details**. Set **Inner aisle (HAC)**, **Outer aisle (cold)** and **Cross aisle** in metres. Recalculate after each change and check clearance at row ends and service racks.
- Inspect the proposal with **Preview in 3D**. After **Apply proposal**, select equipment to change its position, rotation, and load factor. Review containment and pathways under **Aisles & trays**.
- Use **Show 2D** to switch between plans, sections, and elevations. Use the measurement tool for distances and the section tool to define a cut. Use **Drawings** for sheets.
- **Review plan** lists installed equipment and any unapplied layout settings. Use **Choose / change layout preset** to open the settings. In the services zone, **Integrate with existing rack rows (shared aisles)** places shared service and network racks at the ends of compute rows. Single-row pods can also share hot or cold aisles with neighboring pods. Turn off **Keep empty service slots for expansion** to reduce unused slots. Check the preview before applying the proposal.

## Workload

- Under **Select a job**, choose a training or inference workload. Check GPU shares when running several workloads. Place compute equipment before evaluating memory fit and performance.
- Under **Edit conditions**, set precision, sequence lengths, training tokens or request rate, and parallelism. Use **Edit model structure** to change the preset's architecture.
- Under **Estimated results**, compare HBM use and predicted training duration or inference GPU demand. In **Measurement & calibration**, apply a benchmark with comparable conditions or enter your measurements. Send an expansion suggestion to **Layout** when needed.
- For P/D serving, open **Estimated results → Prefill and decode sizing** and select **Recommend counts**. The comparison uses the current parallelism, request rate, token lengths and cache settings within the assigned GPU pool. Compare the smallest candidate predicted to meet your targets with the one-node expansion when available. Check the result's evidence and search range, then use **Apply configuration** to pin both replica counts and recalculate the simulation.
- In **Simulations → Workload performance → Placement and storage**, check whether the replicas fit in the selected compute pool. Choose a placement boundary, such as one rack, and compare normal placement with a rack or CDU offline. The storage study estimates read and write demand for the selected workload.
- For a training workload, open the bandwidth study in the network simulation. Compare the accelerator-side and network-side assumptions before using the estimated training time.
- For aggregated serving, the analytical TPOT estimate accounts for the request rate per replica and time spent on prefill. TPOT can change while capacity stays constant. Check the calibration conditions when using benchmark data.

### P/D splits and token production

1. In **Fixed-load P/D comparison**, set **Concurrent requests** and select **Compare P/D counts**. Each completed request immediately frees a slot for another. Compare output, mean IT power and energy per million output tokens across splits that use the entire allocation. Counts refer to replicas. Check GPUs per replica for each stage.
2. The sizing recommendation looks for candidates at the configured request rate and latency targets. After applying one, check time to first token (TTFT) and time per output token (TPOT) again. [MI355X walkthrough](https://haanjack.github.io/AIDC-Studio-Media/videos/workload-power.mp4)
3. Play **P/D token production**. Empty queues delay the first output. If generated output stays below demand after warm-up, look for sustained growth in the prefill, network/KV or decode queue. A missing network estimate leaves network headroom unknown.

### Joint P/D and KV offload search

Save a storage scenario with a KV cache tier enabled, then select its hall in the P/D power study. Set the IT power budget and check the workload’s TTFT and TPOT targets. Select **Find maximum output**. Each step scales both the saved restore and write rates. At 0% the model recomputes KV. At 100% it uses the saved rates in full.

The search varies stage parallelism and replica counts at each step. It includes storage queue delays and storage power. The result is the highest estimated output among the tested configurations that meet the limits. Lower mean power breaks ties.

To compare draft model placement, select a model and set the draft token count to at least one. Each decode replica shares one of its GPUs with the drafter or reserves an additional GPU from the pool. For manual calibration, disable KV offload and keep the model, GPU, batch and context fixed. Enter TPOT with drafting divided by TPOT without drafting and the additional watts per replica for each placement. Zero keeps the automatic estimate.

### Storage network scenarios

Open **Simulations → Workload performance → Placement and storage → Storage network scenarios** to model GPU clients and storage servers on the same fabric.

1. **Load concurrent traffic example** starts a 1 TB checkpoint upload and a 1 TB restore alongside 4 GB/s of dataset reads. Inference workloads also supply the request rate and the logical KV payload per prompt from the model dimensions and KV precision.
2. Select S3-compatible objects, a host-staged RDMA filesystem or a remote filesystem with NVIDIA GDS. Set bulk chunk and KV object sizes separately for an object gateway. For Lustre, BeeGFS, WEKA or NFS over RDMA, enter the measured read and write ceilings for the deployed client, mount and version. The direct GDS case requires NVIDIA GPU clients and confirmation of the direct cuFile path. [NVIDIA GDS requirements](https://docs.nvidia.com/gpudirect-storage/o-direct-guide/gpudirect-storage-requirements.html)
3. In disaggregated inference, choose a dedicated scale-out path or share the storage access fabric between prefill and decode. Spill and restore can use local host memory, remote RDMA memory or persistent storage. Send only newly computed KV when decode restores its own blocks, forward blocks restored at prefill as well, or send the full prompt to a cold decode pool. Leave the restore percentage blank to use the workload cache trace. [vLLM KV offloading](https://docs.vllm.ai/en/latest/features/kv_offloading_usage/)
4. In **Sizing and rack expansion**, vary the participating clients, additional rack model, uplink and backend limits. Enter a per-server GPU rate if the storage service processes payloads on GPUs. **Traffic by resource** shows directional NIC and uplink load, media bandwidth, GPU DMA and gateway operations. Save the scenario per workload and hall or download the JSON with inputs and both designs.

The inference request rate uses the bandwidth allocated to each concurrent flow. The first rate covers KV handoff and restoration on the request path. The sustained rate also drains asynchronous KV writes. The backlog reports outstanding KV writes accumulating each second at the target request rate. See workload performance for GPU compute time and token latency.

**Worked example.** Start with a hall that has one all-flash storage rack rated at 64 GB/s and a working RDMA filesystem path. Turn off KV offload and dataset reads. Run one 1 TB checkpoint write and one 1 TB restore together, with one uploaded copy and a 10-second target. With spare bandwidth on the other links, the two transfers share the rack's media bandwidth and take about 31.25 seconds each. Adding a second identical rack reduces that to about 15.63 seconds. A 10 GB/s uplink limit in each direction gives 100 seconds in both configurations.

These estimates use the connections designed for one hall and the entered traffic. Proposed racks assume connections at their catalog port rates. Cache capacity assumes unique blocks arrive throughout the retention window. For a site study, supply measured read/write rates, gateway operations and GPU transfer rates at the intended concurrency and block size.

## Power and virtual operations

- In **Power configuration**, set utility supply, distribution, UPS, generators and redundancy. Compare normal operation with feed or module failures under **Simulations → Power failures and operations**. Inspect the affected racks and A/B power paths.
- Open **Simulations → Power and heat balance** to compare idle, daytime and summer peak conditions. Enter the hourly load and outdoor temperature. Check the selected hour's power, water temperatures and heat rejection. Use the 3D view to inspect liquid cooling in the selected hall, or export the calculation details. When the system cannot remove enough heat, check the unmet cooling load and temperature warnings. [Energy and thermal model](https://github.com/haanjack/AIDC-Studio/blob/main/docs/guides/ENERGY-THERMAL-STUDY.ko.md)
- In **Virtual operations**, enter time-varying IT demand, utility and cooling limits, and battery assumptions. Run the scenario to inspect admitted load, curtailed energy, and battery state over time.
- Open **Simulations → Power failures and operations → Outage and maintenance rehearsal** for the selected hall. Choose the CDU to stop and the CDU to use for recovery. Enter the outage and recovery periods, the coolant volume per rack, the return temperature limit and the load during the outage.
- Under **GPU job queue**, specify when each job arrives, how many GPUs it needs, its duration and its priority. Use **Add example jobs** to fill the queue for a trial run. Check the capacity chart for changes in available GPUs and the per-job table for added waits or pauses. [Rehearsal results from the sample hall](https://github.com/haanjack/AIDC-Studio/blob/main/docs/images/manual-rehearsal-en.jpg)

## Cooling

- In **Cooling configuration**, set facility and equipment water temperatures, cooling capacity and redundancy. Check how much heat the liquid loop removes and how much remains on the air side.
- Under **Simulations → Liquid hydraulics**, calculate CDU-to-rack flow, pressure drops and coolant temperatures. You can compare conditions with a stopped CDU or a closed rack valve. In 3D, switch between temperature, flow and relative pressure. [Liquid cooling model](https://github.com/haanjack/AIDC-Studio/blob/main/docs/guides/LIQUID-COOLING-MODEL.ko.md)
- Under **Simulations → Air and temperature**, run the study for the selected hall. Inspect rack inlet temperatures, cooling equipment load and convergence. Use the thermal 3D view to inspect temperature slices and airflow.

## Network and cables

- In **Network configuration**, review fabrics, switch placement, bandwidth and addressing. Compare tier utilisation and cable lengths.
- Select a row in **Cable schedule** to inspect both ports and the route. Open it in 3D or edit its cable type and ports. Review manual connections flagged as conflicts after changes to equipment.
- Export filtered active connections as CSV or HTML. **Topology JSON** exports the complete active physical graph.

### Check rail wiring and rehearse a switch replacement

Open **Network topology** in **Network configuration** or **Simulations → Network performance → Network design**. For a large installation, select **Expand view**.

In the SU editor, filter by logical port count and speed, then choose a model. Changing the filter keeps the installed model selected. For AMD systems, use **Include NVIDIA switches** to see those candidates too. Check both fabric and port configuration against the [AMD MI3XX design examples](https://instinct.docs.amd.com/projects/MI3XX-reference/latest/index.html). A 51.2 Tb/s switch can expose 64 × 800 Gb/s or 128 × 400 Gb/s. The catalog’s Tomahawk 5 model uses two 400 Gb/s logical ports per cage across 64 cages. The DriveNets FSE design pairs Jericho3-AI leaves with Ramon3 spines and reserves 18 network ports and 20 fabric ports on each leaf.

1. In **Explore**, group by **Scalable unit**. Double-click an SU’s host or leaf box, or select it and choose **Open wiring**. The drawing follows every mapped cable from the hosts up to the shared switches. Select a plane if present, then a rail to isolate its wiring. Choose **Overview** to return.
   - Select a switch to see its numbered ports. A dashed outline means a port is wired outside the current view. Select a port to highlight its cable and select the peer below the grid to follow it. A port with breakout lanes can list several peers.
   - The leaf’s host count counts each server once, even if several cables connect it to that leaf. Filter the port list by **Hosts** or **Uplinks**.
2. In **Workload**, pause at a sample and select a leaf. Choose **Replace switch**, **Take switch offline** and then **Connect replacement**. If the offline device is on another page, select the range marked with an exclamation point to jump to it. **End scenario** returns to the original design. The rehearsal leaves the saved wiring unchanged.
   - A replacement must preserve existing port numbers and speeds, including links to other SUs. Verify the physical cage mapping, optics, firmware and network settings separately.
3. In **Path test**, choose the source and destination SUs under **From** and **To**. Each choice selects a server. Use **Set source** and **Set destination** to test specific devices. **Show path wiring** follows the physical hops between them. Disable a device or a link to compare the original path and a surviving path. The rack name locates the switch. The shared label reflects the groups it serves.

For example, a 1,024-GPU MI355X deployment with four 32-node SUs uses one leaf per SU on each rail. Each leaf serves 32 hosts. With 38 uplinks at 400 Gb/s per leaf, taking one leaf offline reduces that rail’s capacity from 60.8 Tb/s to 45.6 Tb/s. Select **All rails** to compare the change across the fabric.

Capacity sums the one-way ratings of active links in the selected fabric or rail. Paging through SUs keeps that scope. Moving dashes indicate eligible links. Tier load estimates the effect of serving the same workload demand with the remaining capacity. **Path test** checks physical reachability. Use **Workload** to estimate the impact on training.

### Fail and restore one server during replay

In **Network configuration → Network topology → Workload**, select a job and start playback. Choose the rack and node in **Server**, then select **Fail server**. Only that server loses its assigned GPUs and links across all rails. **Restore server** leaves independent cable and NIC faults in place.

A missing participant stalls synchronous training. The estimated missed tokens remain visible after recovery. Inference loses only the replicas using that server. With separate Prefill and Decode pools, the smaller surviving capacity limits output. If both pools can still serve demand, output can remain unchanged.

Replay estimates a fixed placement in inventory order. It excludes migration, restart and checkpoint reload time. Inference output estimates the steady-state effect of server outages alone. Power and traffic demand above the chart remain at baseline.

### Test a cable or NIC failure during training

1. In **Network topology → Workload**, select a training job. Record baseline step time and throughput.
2. During playback, select a cable in the port list and choose **Disable** to cut one link. Select a NIC on a different rail to disable every channel on that card.
3. Restore one component at a time. Compare **Training throughput vs. baseline** with **Slowest host NIC capacity**. Rail capacity covers the deployment, while training estimates cover only the selected pool. A fault outside the pool can change one without affecting the other. Select **Clear fault history** before the next run. [Watch failure and recovery](https://haanjack.github.io/AIDC-Studio-Media/videos/network-fault-replay-en.mp4)

The model assumes the slowest host participates and redistributes traffic across surviving NICs. It accounts for compute and communication overlap and excludes communication restart time.

## 3D view

- Select server and switch ports to trace their peers. Overhead trays display a sample of cables. Use the cable schedule for counts and match each management port to its switch.
- Select the CDU supply and return ports to inspect connected pipes and calculated flow. Check which racks require liquid cooling before flagging a pipe that ends ahead of an air-cooled rack.
- Open **3D view** beside the hall tabs. Drag with the left mouse button to orbit. Drag with the middle or right button to pan and scroll to zoom.
- Choose a view task to show the layers for layout, networking, cooling or architecture. Use **Layers** to adjust individual layers and **Advanced options** to access external renderers.
- Choose a camera preset or use **Walk** to look along aisles. Select equipment to inspect specifications, connections, simulated results, and imported observations.
- In **Layers**, enable **Rack lighting** to see highlights on nearby server and switch faces. It starts off. **Rack demo** turns it on temporarily and restores your lighting choice when the demo ends.
- With **Equipment LEDs** on, **Rack demo** plays available workload and network traces at 30× speed. The flashes illustrate compute load and peak network utilization across the simulated fabric. Use the time and power readout to pause or resume. If a trace is unavailable, those LEDs keep their usual pattern.
- Use **Show with 2D** to compare with the plan. **PNG** saves the view. **GLB** saves the selected hall's 3D model.

## Catalog

- In **Catalog**, use **Search equipment** to look up a model, manufacturer, category or ID. Select a result to check dimensions, power, cooling, specifications and price. In **Cables**, search by type and speed, such as `400G DAC`. [Catalog search example](https://github.com/haanjack/AIDC-Studio/blob/main/docs/images/manual-catalog-en.jpg)
- Create a custom item or rack configuration, or copy a built-in item before editing it. When you place the item, check its position and load in **Layout** and the resulting requirements in **Power configuration** and **Cooling configuration**.

## Cost and schedule

- In **Costs and cable reports**, review equipment and operating costs. Search the BOM by item name or ID. The table totals the items it shows. **Full BOM CSV** saves the complete BOM. Electricity and water prices come from **Site and spaces**. Equipment prices come from the catalog.
- Use **Schedule** to adjust deployment phases, procurement, and installation dates. Check whether utility supply and equipment will be available by the target dates.

## Drawings and exports

- Use **Drawings** to inspect plan, section, and elevation sheets. Choose the units and language under **Settings → Project**.
- In **Documents**, look up an export by name, filename or format. Try `cable CSV` for the cable schedule or `design PDF` for the design document's print control. Use **Save project JSON** for an editable copy of the project. [Cable export search example](https://github.com/haanjack/AIDC-Studio/blob/main/docs/images/manual-exports-en.jpg)
- Under **Acceptance results**, use **Import results JSON** to add an acceptance run to the open project. Review the run and its failures here after importing it.

## Settings and help

- **General** stores screen language, theme, and menu appearance in the browser. **Project** stores output language and drawing units in the project.
- In **Keyboard shortcuts**, find the command and click its key combination to record a new one. Use **Unassign** to disable it or **Restore** to return to the default.
- Open **This page** in Help for the current workspace's instructions and shortcuts. In **Settings → About**, check the installed version or click **Check for updates** to find packages for your edition. The open-source notices and asset credits are on the same page.

## Design assistant

- With a project open, select **Design assistant** in the top bar. Ask where to change the output language. The built-in help can answer this without a model connection. Select **Show on screen** in the answer to open **Settings → Project** and highlight **Output language**. [Guidance in the app](https://github.com/haanjack/AIDC-Studio/blob/main/docs/images/manual-assistant-en.jpg)
- In **Preferences → AI connection**, enter the OpenAI-compatible base URL and model. If required, enter the API key for that address. **Test connection** generates a short response with the entered settings. Use **Save** to apply the settings for this AIDC server.
- For an internet-hosted model, use an HTTPS endpoint and allow it in the AIDC server configuration. [Model connection setup](https://github.com/haanjack/AIDC-Studio/blob/main/docs/STANDALONE.md#configuration)
- A connected model receives the question and recent messages in the conversation. Enable **Include current screen** to share the page, hall, selected equipment and analysis summary. For a model on another machine, check the address and confirm before sharing this context. Confirm again when you switch the project or model connection.

## Ask about a design or edit an SU draft

Open a project and ask the assistant “Show current output throughput” or “What is the installed IT power?” Answers marked **In app** use the current design and analysis. These exchanges stay out of model requests. Run the relevant study if the result is missing or stale.

“Set 4 SUs” previews the change alongside the current plan. Choose **Apply to SU draft** to review it in **Compute and SUs**. Give one target at a time, such as “Set 1 storage rack per SU”. Apply a layout proposal to change installed equipment. Select the SU type first if there are several.

With a model on this computer or LAN, you can also type “Let’s go with four scalable units.” If you leave the model blank, the app prefers `muse-glimmer` when listed and otherwise picks the first model. **Request interpreted** uses only the sentence you just typed. The app shows a proposal only when the model agrees with the field and quantity the app found. Specify the final quantity for increases and decreases.

## Change a design setting

Select a recent project to preview its floor plan. Click **Open** below the list to enter the selected project.

Ask the assistant for one new value at a time, in English or Korean.

- “Set GPU to H100” — select the SU first. Review the rack and placement template, then choose **Apply to SU draft**. Save and place the draft separately.
- “Set the network to RoCE 800G” — changes the scale-out fabric and switch. Spine and load balancing return to defaults.
- “Set IT budget to 1.5 MW” — targets the current hall. Battery runtime and power factor apply across the project.
- “Set supply air to 21°C” — changes project cooling. You can also set TCS supply and FWS supply and return temperatures.
- “Set Workload #1 TTFT to 900 ms” — targets an inference workload in this hall. You can also change TPOT, request rate, input or output length and P/D serving mode.

Review the old and new values before clicking **Apply to project**. Request a new preview if the design changes.

MCP clients can read `settings` and `snapshotId` from `aidc_design` and pass the request to `aidc_preview_setting`. To apply a read-only preview, paste its `reviewCommand` into the app assistant in the same hall.

## Local MCP

Use ChatGPT desktop or Claude Desktop to read AIDC Studio designs and study results. Open **Preferences → MCP sharing** in the lower left. Run the desktop app on the same computer as your AI client.

1. Select a project and data hall. Wait for automatic checks. Run any energy, hydraulic or CFD studies you want to share.
2. Review the design and study list, including any unsaved changes. Choose **Duration** and select **Share read-only**.
3. Under **Client setup**, choose your app. **Copy settings** copies the entire read-only block. Register the entry once.

In `aidc_design`, `hall.gpuCount` counts installed GPUs. `hall.scalableUnits` lists saved SU definitions or a grouping derived from installed racks. Draft edits in the SU editor stay private.

Try “How many GPUs and racks would this hall need with four SUs?” The client passes the `snapshotId` from `aidc_design` to `aidc_preview_su_change`. Choose one target at a time. You can set SU count, compute racks per SU, or storage, CPU and management racks per SU or shared across the hall. Select the intended SU when several definitions exist.

The preview checks quantities, pod grouping and CDU constraints for the selected plan. It leaves the layout and simulations untouched. To review the change against your current draft, select the same hall and SU and paste the returned `reviewCommand` into the app assistant. The MCP tool works with the local model offline.

| Client | Where to add the entry |
| --- | --- |
| [ChatGPT desktop](https://learn.chatgpt.com/docs/extend/mcp?surface=app) | Add the `[mcp_servers.aidc_studio]` section to the local Codex host's `~/.codex/config.toml`. |
| [Claude Desktop](https://modelcontextprotocol.io/docs/develop/connect-local-servers) | Open Settings → Developer → Edit Config. Paste the JSON into an empty file. If other entries exist, merge only `aidc_studio` under `mcpServers`. |

To disconnect one app, remove `aidc_studio` from its MCP configuration and restart that app. **Stop sharing** in AIDC Studio blocks further reads for all clients.

Restart the client and ask “From AIDC Studio, report this hall's GPU count, design IT power and three hottest rack inlets.” Copy the settings again if you move the app or change the project storage path.

- **30 minutes** is the default. Switching projects or halls or closing the window can end the session earlier.
- **Until stopped** saves a fixed copy on this computer. Queries stop when the AIDC Studio server exits and resume with the same copy on restart. Switching projects or deleting the original leaves that copy in place.
- **Update copy** replaces the shared design and results with the current selection and applies the chosen duration. **Stop sharing** revokes access and removes the persistent copy.

Project totals, network capacity and hourly energy cover the project. Equipment, cable bundles with both ends in the hall, hydraulics and CFD cover the selected hall. Multi-hall workloads report whole-job estimates. A missing or stale study is marked unavailable. Clients cannot edit a design or start calculations.

**Privacy** · A client can send the retrieved data to its provider even when the MCP process runs locally. Stopping access leaves previously received conversations intact.

## Use Ollama in the app

Select **Preferences → AI connection → Find Ollama models**. Choose an installed chat model, select **Test connection** to generate a short response, then **Save**. Discovery and the test prompt exclude project data. In a conversation, enable **Include current screen** when needed.

Install a local chat model if you have only embedding models or cloud aliases. Discovery defaults to `http://127.0.0.1:11434/v1`. To use another local port, set a loopback `OLLAMA_HOST` before launching the AIDC server. [Ollama configuration](https://docs.ollama.com/faq)
