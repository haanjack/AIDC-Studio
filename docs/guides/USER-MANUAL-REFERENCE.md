# Reference

## GPU scales in example projects

Choose a GPU model to see quantities supported by its vendor reference. The selected quantity determines the server and compute-rack counts.

- **GB300 NVL72** offers 72, 144, 288, and 576 GPUs in one, two, four, and eight racks. [NVIDIA NVL72 AI Factory](https://docs.nvidia.com/enterprise-reference-architectures/nvl72-ai-factory/latest/network-logical-architecture.html)
- **DGX B300** starts with a single eight-GPU server. A four-server rack contains 32 GPUs. The Quantum-X800 and AC Power SuperPOD reference defines one SU as 72 servers and 576 GPUs. Options also include 1,152 and 2,304 GPUs. [NVIDIA DGX B300 AC SuperPOD](https://docs.nvidia.com/dgx-superpod/reference-architecture/scalable-infrastructure-b300-xdr/latest/dgx-superpod-architecture.html)
- **MI355X** uses eight GPUs per server. Options include 8, 128, 256, 512, 1,024, and 2,048 GPUs from the node and cluster sizes in the MI3XX network reference. [AMD Instinct MI3XX Reference Design](https://instinct.docs.amd.com/projects/MI3XX-reference/latest/index.html#network-design-examples)

The DGX B300 example uses 10U air-cooled servers and eight-GPU NVLink domains within each server. Aisles, supporting equipment, and workload request rates are simulation inputs. The selected scale and its source are saved in the project's design notes.

## Scope of inputs and results

- **Project** · Site and climate, utility feeds, power and cooling system settings, the catalog, and output language.
- **Selected hall** · Dimensions, equipment placement, power and cooling limits, 2D and 3D views, and thermal analysis. Check the hall tabs to see which one is active.
- **Analysis cluster** · The hardware basis for workload simulation. Check the included halls and placed platform after choosing a cluster.
- **This browser** · Screen language, theme, navigation, and shortcuts. **AI connection** settings apply to the connected server.

## Common metrics

- **kW and MW** measure active power required by equipment or the facility. **MVA** measures apparent power used to compare utility capacity.
- **PUE** divides total facility power by IT power. It changes with the power and cooling assumptions.
- **Max rack inlet temperature** is the highest calculated temperature at a rack's inlet face. Check the hall, solver conditions, and convergence alongside it.
- **HBM fit** compares estimated accelerator memory needs, including model weights and KV cache, with usable HBM.
- **Required GPUs** estimates the quantity for the training target or inference request rate. Check the placed GPU count separately in the cluster simulation basis.

## Workload provenance

- An **official config** supplies model architecture such as layer counts, parameters, and attention. The verification date records when that specification was checked.
- **Measurement & calibration** accepts public benchmarks and your own measurements. Match the model, accelerator, precision, sequence lengths, and latency target. The benchmark round and source retrieval date describe different events.
- For disaggregated prefill and decode, **Total GPUs** counts both pools. The corresponding InferenceX **output throughput per GPU** uses the size of the decode pool.
- **Uncalibrated** results use the simulator's default assumptions. If calibration is not applied, compare the current serving conditions with the saved calibration.

## File formats

- **.aidc.json** contains an editable project copy. Use **Open project file** on Home to load it.
- **Layout JSON, OpenUSD, and GLB** describe layouts or geometry for other tools. GLB from the analysis window contains the selected hall.
- **PNG and SVG** are a screenshot from 3D analysis and an exported drawing sheet, respectively.
- **CSV and HTML** are used for schedules, BOMs, design reports, and other review deliverables. Consult the relevant workspaces for server-managed revisions and facility observations.

## Default controls

- **Ctrl/Cmd+S** saves · **Ctrl/Cmd+Z** undoes · **Ctrl/Cmd+,** opens Settings
- **1–5** switches 3D, plan, section, elevation, and split view when the viewport has focus
- **Esc** cancels a selection or closes a window. In Walk mode it releases pointer lock first.
- **Shift** modifies 3D movement speed or height. Hold **Space** and drag to pan temporarily in 2D or a drawing.
- Find active bindings under **Settings → Keyboard shortcuts** or **This page** in Help.

## When results are missing

- If Workload has no accelerators, place compute racks in **Layout** and check the selected analysis cluster.
- If the temperature field is missing, choose the hall and run thermal analysis in **Cooling**. Open 3D for that hall to see the result.
- If public measurements cannot be refreshed, check the server connection and the selected model. Compare the saved calibration settings with the conditions of the source measurement.
- If the workspace is read-only, check the edit lock. Offline edits are stored in the browser. Use **Save project JSON** to retain a copy.

Results are estimates based on the inputs and modelling assumptions. Procurement, construction, and final cooling and power designs require project-specific engineering checks.
