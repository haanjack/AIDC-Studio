# Feature guide

## Projects and versions

- **Empty site** starts with one unpopulated hall. Under **Example project**, choose NVIDIA GB300 NVL72, DGX B300 servers, or AMD MI355X, then select a GPU count from the vendor reference. Use **Copy current** to create a separate design for comparison.
- Use **Save project** to store the design. With a server connection, use **Versions** to inspect changes to equipment and design metrics or restore an earlier revision.
- Server-side deletions can be restored from **Recently deleted**. After changing **Storage location**, the server uses the new folder. Move older projects by opening or copying files from their previous location.

## Halls, site, and spaces

- Select a hall using the tabs above the workspace. **New hall** creates an empty hall. Use the adjacent menu to rename or duplicate a hall, with or without its equipment.
- In **Site → Site settings**, set climate, utility capacity and availability, and electricity and water prices. Set dimensions, floor loading, and capacity limits for each hall.
- Use **Space design** to draw support spaces such as electrical or mechanical rooms. Use **Facility assets** to place equipment or design envelopes and review imported observations against user-defined ranges.

## Compute configuration

- In an example project, **DGX B300** can start with one eight-GPU server. Workload analysis uses its air-cooled power and thermal load and eight-GPU scale-up domain. Multiple servers scale out through the rack and fabric.
- In **Compute**, compare accelerator, HBM, node, and cooling specifications. Choose a supported server or rack platform, a layout template, and the number of deployment units.
- A deployment unit groups compute racks and their supporting equipment for placement. Send the configuration to **Layout** to review and apply a proposal.

## Layout and 2D views

- In **Review plan**, check the selected hall's layout inputs. Use **Configure** for quantities, aisles, cooling equipment, switches, and limits. Use **Fit current hall** to search within the existing envelope and budgets.
- Inspect the proposal with **Preview in 3D**. After **Apply proposal**, select equipment to change its position, rotation, and load factor. Review containment and pathways under **Aisles & trays**.
- Use **Show 2D** to switch between plans, sections, and elevations. Use the measurement tool for distances and the section tool to define a cut. Use **Drawings** for sheets.

## Workload

- Under **Select a job**, choose a training or inference workload. Check GPU shares when running several workloads. Place compute equipment before evaluating memory fit and performance.
- Under **Edit conditions**, set precision, sequence lengths, training tokens or request rate, and parallelism. Use **Edit model structure** to change the preset's architecture.
- Under **Estimated results**, compare HBM use and predicted training duration or inference GPU demand. In **Measurement & calibration**, apply a benchmark with comparable conditions or enter your measurements. Send an expansion suggestion to **Layout** when needed.
- For P/D serving, open **Estimated results → Prefill and decode sizing** and select **Recommend counts**. The comparison uses the current parallelism, request rate, token lengths and cache settings within the assigned GPU pool. It shows the smallest configuration predicted to meet your targets and the effect of using one more node. **Apply configuration** pins both replica counts and recalculates the simulation.
- In **Simulations → Workload performance → Placement and storage**, check whether the replicas fit in the selected compute pool. Choose a placement boundary, such as one rack, and compare normal placement with a rack or CDU offline. The storage study estimates read and write demand for the selected workload.
- For a training workload, open the bandwidth study in the network simulation. Compare the accelerator-side and network-side assumptions before using the estimated training time.

### Storage network scenarios

Open **Simulations → Workload performance → Placement and storage → Storage network scenarios** to model GPU clients and storage servers on the same fabric.

1. **Load concurrent traffic example** starts a 1 TB checkpoint upload and a 1 TB restore alongside 4 GB/s of dataset reads. Inference workloads also supply the request rate and the logical KV payload per prompt from the model dimensions and KV precision.
2. Select S3-compatible objects, a host-staged RDMA filesystem or a remote filesystem with NVIDIA GDS. Set bulk chunk and KV object sizes separately for an object gateway. For Lustre, BeeGFS, WEKA or NFS over RDMA, enter the measured read and write ceilings for the deployed client, mount and version. The direct GDS case requires NVIDIA GPU clients and confirmation of the direct cuFile path. [NVIDIA GDS requirements](https://docs.nvidia.com/gpudirect-storage/o-direct-guide/gpudirect-storage-requirements.html)
3. In disaggregated inference, choose a dedicated scale-out path or share the storage access fabric between prefill and decode. Spill and restore can use local host memory, remote RDMA memory or persistent storage. Send only newly computed KV when decode restores its own blocks, forward blocks restored at prefill as well, or send the full prompt to a cold decode pool. Leave the restore percentage blank to use the workload cache trace. [vLLM KV offloading](https://docs.vllm.ai/en/latest/features/kv_offloading_usage/)
4. In **Sizing and rack expansion**, vary the participating clients, additional rack model, uplink and backend limits. Enter a per-server GPU rate if the storage service processes payloads on GPUs. **Traffic by resource** shows directional NIC and uplink load, media bandwidth, GPU DMA and gateway operations. Save the scenario per workload and hall or download the JSON with inputs and both designs.

The inference request rate uses the bandwidth allocated to each concurrent flow. The first rate covers KV handoff and restoration on the request path. The sustained rate also drains asynchronous KV writes. The backlog reports outstanding KV writes accumulating each second at the target request rate. See workload performance for GPU compute time and token latency.

**Worked example.** Use the MI355X 512-GPU hall and its 64 GB/s all-flash rack. Turn off KV offload and dataset reads. Request one simultaneous 1 TB write and one 1 TB restore, with one uploaded copy, a 10-second target and a working RDMA filesystem path. Each transfer takes about 31.25 seconds. Adding a second identical rack reduces that to about 15.63 seconds. A 10 GB/s uplink limit in each direction gives 100 seconds in both configurations.

These estimates use the connections designed for one hall and the entered traffic. Proposed racks assume connections at their catalog port rates. Cache capacity assumes unique blocks arrive throughout the retention window. For a site study, supply measured read/write rates, gateway operations and GPU transfer rates at the intended concurrency and block size.

## Power and virtual operations

- In **Power**, set utility supply, distribution, UPS, generators, and redundancy. Compare normal operation with feed or module failures. Inspect the affected racks and A/B power paths.
- In **Virtual operations**, enter time-varying IT demand, utility and cooling limits, and battery assumptions. Run the scenario to inspect admitted load, curtailed energy, and battery state over time.
- Open **Simulations → Power failures and operations → Outage and maintenance rehearsal** for the selected hall. Choose the CDU to stop and the CDU to use for recovery. Enter the outage and recovery periods, the coolant volume per rack, the return temperature limit and the load during the outage.
- Under **GPU job queue**, specify when each job arrives, how many GPUs it needs, its duration and its priority. **Add example jobs** is a shortcut to trying the comparison. After the run, use the charts and the per-job table to see when cooling limits reduce GPU availability and how jobs wait or pause. [Rehearsal results from the sample hall](https://github.com/haanjack/AIDC-Studio/blob/main/docs/images/v0.1.8-rehearsal-en.png)

## Cooling

- Set facility and technology water temperatures, cooling capacity, and redundancy. Review the heat removed by liquid and the remaining air-side load.
- Run thermal analysis for the selected hall. Inspect rack inlet temperatures, cooling equipment load, and convergence. Select another hall and run its analysis to obtain its temperature field.
- Use the thermal 3D view to inspect temperature slices and airflow. Compare locations across changes to placement and cooling assumptions.

## Network and cables

- In **Network**, review fabrics, switch placement, bandwidth, and addressing. Compare tier utilisation and cable lengths.
- Select a row in **Cable schedule** to inspect both ports and the route. Open it in 3D or edit its cable type and ports. Review manual connections flagged as conflicts after changes to equipment.
- Export filtered active connections as CSV or HTML. **Topology JSON** exports the complete active physical graph.

## 3D analysis

- Open **3D analysis** beside the hall tabs. Drag with the left mouse button to orbit. Drag with the middle or right button to pan and scroll to zoom.
- Choose a camera preset or use **Walk** to look along aisles. Select equipment to inspect specifications, connections, simulated results, and imported observations.
- Use **Show with 2D** to compare with the plan. **PNG** saves the view. **GLB** saves the selected hall's 3D model.

## Catalog

- In **Catalog**, try `GB-300 NVIDIA` to find a rack. Search by model, manufacturer, category or ID, and narrow the list with the filters. Select a row to review the dimensions, cooling requirements, provenance and price. The **Cables** tab accepts a type and speed, such as `400G DAC`. [Catalog search example](https://github.com/haanjack/AIDC-Studio/blob/main/docs/images/v0.1.8-catalog-en.png)
- Create custom items or rack configurations using the catalog fields. After application, check placement and load under **Layout** and the resulting requirements under **Power** and **Cooling**.

## Cost and schedule

- In **Costs and cable reports**, review equipment and operating costs. Search the BOM by item name or ID. The table totals the items it shows. **Full BOM CSV** saves the complete BOM. Electricity and water prices are in **Site**, and equipment prices come from the catalog.
- Use **Schedule** to adjust deployment phases, procurement, and installation dates. Check whether utility supply and equipment will be available by the target dates.

## Drawings and exports

- Use **Drawings** to inspect plan, section, and elevation sheets. Choose the units and language under **Settings → Project**.
- In **Documents**, look up an export by name, filename or format. Try `cable CSV` for the cable schedule or `design PDF` for the design document's print control. Use **Save project JSON** for an editable copy of the project. [Cable export search example](https://github.com/haanjack/AIDC-Studio/blob/main/docs/images/v0.1.8-exports-en.png)
- Under **Acceptance results**, use **Import results JSON** to add an acceptance run to the open project. Review the run and its failures here after importing it.

## Settings and help

- **General** stores screen language, theme, and menu appearance in the browser. **Project** stores output language and drawing units in the project.
- In **Keyboard shortcuts**, find the command and click its key combination to record a new one. Use **Unassign** to disable it or **Restore** to return to the default.
- Open **This page** in Help for the current workspace's instructions and shortcuts. In **Settings → About**, check the installed version or click **Check for updates** to find packages for your edition. The open-source notices and asset credits are on the same page.
