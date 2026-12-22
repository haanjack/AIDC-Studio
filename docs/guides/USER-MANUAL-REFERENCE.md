# Reference

## Power and heat rejection

The power and heat study draws on EnergyPlus 24.2 for chiller heat balance, the 2013 LBNL study for calibration methods, and the 2017 DOE/LBNL guide for metering boundaries. The model guide records the equations and estimated coefficients used here. [EnergyPlus chiller model](https://github.com/NatLabRockies/EnergyPlus/blob/v24.2.0/doc/engineering-reference/src/simulation-models-encyclopedic-reference/chillers.tex) · [LBNL energy-use study](https://bies.lbl.gov/publications/demonstration-data-center-energy-use) · [DOE/LBNL metering guide](https://datacenters.lbl.gov/resources/data-center-metering-and-resource-guide) · [Model scope](https://github.com/haanjack/AIDC-Studio/blob/main/docs/guides/ENERGY-THERMAL-STUDY.ko.md)

## Liquid cooling hydraulics

The hydraulic model draws on EPANET 2.2 for flow and pressure, LBNL Modelica Buildings 14.0.0 for steady-state CDU heat balance, and Haaland (1983) for turbulent friction. AIDC Studio implements its own solver. [EPANET network model](https://github.com/USEPA/EPANET2.2/blob/master/User_Manual/docs/3_network_model.rst) · [LBNL CDU model](https://simulationresearch.lbl.gov/modelica/releases/v14.0.0/help/Buildings_Fluid_DataCenters_CDUs_BaseClasses.html) · [Haaland (1983)](https://doi.org/10.1115/1.3240948) · [Hydraulic assumptions and checks](https://github.com/haanjack/AIDC-Studio/blob/main/docs/guides/LIQUID-COOLING-MODEL.ko.md)

## GPU scales in example projects

In **Example project**, the **Cluster configuration** list groups published GPU and alternative-accelerator clusters, GPU equipment studies and planning studies. Choose a configuration and a **GPU count** or **Accelerator count**. The dialog shows how many servers or compute trays and racks the example will create.

The dialog links to the source for each example. The generated project's design notes record that source and the selected scale. Check the cluster reference for the assumptions behind the rack layout, fabric and simulation inputs. [Cluster references](https://github.com/haanjack/AIDC-Studio/blob/main/docs/guides/CLUSTER-REFERENCES.ko.md)

## Scope of inputs and results

- **Project** · The site and climate, utility feeds, power and cooling systems, and catalog apply to the project. In **Settings → Project**, set the **Output language** for generated reports, drawings and BOMs, and choose **Drawing units** for exported drawings. Choose the interactive plan's display units in the 2D view.
- **Selected hall** · Dimensions, equipment placement, power and cooling limits, 2D and 3D views, and thermal analysis. Check the hall tabs to see which one is active.
- **Analysis cluster** · The hardware basis for workload simulation. Check the included halls and placed platform after choosing a cluster.
- **This browser** · **Settings → General → Screen language** applies to the interface, help and assistant replies. The theme, navigation and keyboard shortcuts are also stored in this browser. **AI connection** settings are shared by people connected to the AIDC server.

## Common metrics

- **kW and MW** measure active power required by equipment or the facility. **MVA** measures apparent power used to compare utility capacity.
- **PUE** divides total facility power by IT power. It changes with the power and cooling assumptions.
- **Max rack inlet temperature** is the highest calculated temperature at a rack's inlet face. Check the hall, solver conditions, and convergence alongside it.
- **HBM fit** compares estimated accelerator memory needs, including model weights and KV cache, with usable HBM.
- **Required GPUs** estimates the quantity for the training target or inference request rate. Check the placed GPU count separately in the cluster simulation basis.
- In the CDU rehearsal, **Available GPUs** counts the liquid-cooled GPUs the model can keep running at each point in the selected hall. Read it with the return temperature limit and the recovery settings. A job may wait or pause when capacity drops. The queue gives urgent jobs priority, then considers jobs in arrival order.

- **Energy per 1M output tokens** equals mean IT power in kW × 1,000,000 ÷ (3,600 × output tokens per second). Power includes the allocated share of the network. Output excludes input tokens and cache hits.
- **Requested output** equals requests per second × output tokens per request. **Generated output** is the current rate. **Output tokens so far** counts tokens generated since playback started.

## Workload provenance

- An **official config** supplies model architecture such as layer counts, parameters, and attention. The verification date records when that specification was checked.
- **Measurement & calibration** accepts public benchmarks and your own measurements. Match the model, accelerator, precision, sequence lengths, and latency target. The benchmark round and source retrieval date describe different events.
- For disaggregated prefill and decode, **Total GPUs** counts both pools. The corresponding InferenceX **output throughput per GPU** uses the size of the decode pool. The facility-normalized curve reconstructs aggregate output and divides it by the GPU count across both pools.
- **Uncalibrated** results use the simulator's default assumptions. If calibration is not applied, compare the current serving conditions with the saved calibration.

## File formats

- **.aidc.json** contains an editable project copy. Use **Create a copy from a file…** on Home to load it.
- **Layout JSON, OpenUSD, and GLB** describe layouts or geometry for other tools. GLB from the analysis window contains the selected hall.
- **PNG and SVG** are a screenshot from 3D analysis and an exported drawing sheet, respectively.
- **CSV and HTML** are used for schedules, BOMs, design reports, and other review deliverables. Consult the relevant workspaces for server-managed revisions and facility observations.
- **Cable CSV** contains port-level connections when the project uses the detailed cable schedule. If the panel offers a cable runs CSV, it lists runs and quantities. On a connected server, the deployment ZIP can include the detailed ports and labels for a large project.
- **CDU rehearsal JSON** records the input settings, GPU and temperature time series, and queue outcomes. Download it with **Results JSON** in the rehearsal.
- **Acceptance results JSON** records a test run. Import it through **Documents → Acceptance results** for the project that produced it.

## Default controls

- **Ctrl/Cmd+S** saves · **Ctrl/Cmd+Z** undoes · **Ctrl/Cmd+,** opens Settings
- **1–5** switches 3D, plan, section, elevation, and split view when the viewport has focus
- **Esc** cancels a selection or closes a window. In Walk mode it releases pointer lock first.
- **Shift** modifies 3D movement speed or height. Hold **Space** and drag to pan temporarily in 2D or a drawing.
- Find active bindings under **Settings → Keyboard shortcuts** or **This page** in Help.

## Project storage and updates

- Open **Settings → General → Storage location…** to see the server project folder. A newly selected folder takes effect after the server restarts. The desktop app restarts its local server and reloads the window. The old folder keeps its projects and history.
- Use **Browser storage** in the project menu to find local copies and drafts. To keep an editable backup of the open project, download it with **Documents → Save project JSON**. Back up the active data directory before replacing the app if you need to keep server data and version history. [Package and data locations](https://github.com/haanjack/AIDC-Studio/blob/main/tools/release/README-RELEASE.md)
- Open **Settings → About → Check for updates** and choose the file for your edition and platform. Use **Open GitHub release** to view release files in your browser. Sign in there if the release is private. [Latest release](https://github.com/haanjack/AIDC-Studio/releases/latest)

## When results are missing

- If Workload has no accelerators, place compute racks in **Layout** and check the selected analysis cluster.
- If the temperature field is missing, choose the hall and run **Simulations → Air and temperature**. Open the 3D view for that hall to see the result.
- If public measurements cannot be refreshed, check the server connection and the selected model. Compare the saved calibration settings with the conditions of the source measurement.
- If the workspace is read-only, check who holds the edit lock.

Results are estimates based on the inputs and modelling assumptions. Procurement, construction, and final cooling and power designs require project-specific engineering checks.
