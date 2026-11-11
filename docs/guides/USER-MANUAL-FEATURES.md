# Feature guide

## Projects and versions

- **Empty site** starts with one unpopulated hall. Under **Example project**, choose NVIDIA GB300 NVL72, DGX B300 servers, or AMD MI355X, then select a GPU count from the vendor reference.
- To start from an existing design, open it from **Recent projects**, then choose **Save as…** in the top project menu. Enter a new name and select **Save and open** to continue in a separate project while preserving the original. Expand **Edit project details (optional)** to change the client or site details at the same time.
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

## Power and virtual operations

- In **Power**, set utility supply, distribution, UPS, generators, and redundancy. Compare normal operation with feed or module failures. Inspect the affected racks and A/B power paths.
- In **Virtual operations**, enter time-varying IT demand, utility and cooling limits, and battery assumptions. Run the scenario to inspect admitted load, curtailed energy, and battery state over time.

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

- Use **Catalog** to inspect equipment dimensions, power and cooling requirements, provenance, and cost. Choose an item to place it in the current hall.
- Create custom items or rack configurations using the catalog fields. After application, check placement and load under **Layout** and the resulting requirements under **Power** and **Cooling**.

## Cost and schedule

- Use **Cost** to review equipment and operating expenses based on placed quantities and unit prices. Find electricity and water prices in **Site**, and equipment prices in the catalog.
- Use **Schedule** to adjust deployment phases, procurement, and installation dates. Check whether utility supply and equipment will be available by the target dates.

## Drawings and exports

- Use **Drawings** to inspect plan, section, and elevation sheets. Choose the units and language under **Settings → Project**.
- Use **Documents** for design reports, deployment bundles with BOM, cable and IP plans, and model exports. Choose **Save project JSON** to retain an editable copy.

## Settings and help

- **General** stores screen language, theme, and menu appearance in the browser. **Project** stores output language and drawing units in the project.
- In **Keyboard shortcuts**, find the command and click its key combination to record a new one. Use **Unassign** to disable it or **Restore** to return to the default.
- Use **This page** in Help to find guidance and active shortcuts for the current task. **About** contains version information, open-source notices, and asset credits.
