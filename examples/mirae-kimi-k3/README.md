# MI355X cluster

A fictional, reusable showcase of a two-hall inference campus. Create it from **Home → MI355X cluster**, or open `project.json` with **Open project file**.

- 140 AMD MI355X DLC racks × 8 eight-GPU nodes = **8,960 GPUs**.
- Hall P: 100 racks, 6,400 GPUs, 800 eight-GPU prefill replicas.
- Hall D: 40 racks, 2,560 GPUs, 320 eight-GPU decode replicas.
- Kimi K3 model preset; FP4 weight-storage approximation, FP8 KV, 32K input / 2K output, 70 req/s target, 15 s TTFT and 50 ms TPOT planning SLOs.
- Six support spaces: network room, two electrical rooms, battery room, cooling plant and heat rejection yard.
- Twelve manually sized facility-group envelopes connect UPS, transformer, switchgear, battery, generator and mechanical design assets to those spaces. These are aggregate planning areas, not a second BOM or a claim of manufacturer service clearances.
- Seven catalog planning items: four network racks in the meet-me room and three facility CDUs in the cooling plant. These demonstrate spatial planning and do not add capacity or a second engineering BOM.
- Joined Ethernet fabric with physical super-spine racks; one manually reviewed service-loop cable demonstrates expert overrides.
- Two operating scenarios compare the same grid reduction and cooling maintenance with and without a 6 MWh scenario battery.

The 100/40 split was selected after the model showed a prefill bottleneck under the long-input scenario. It is not a measured optimum or a real deployment benchmark. Kimi K3 architecture comes from [Moonshot's official config](https://huggingface.co/moonshotai/Kimi-K3/raw/main/config.json) and [model card](https://huggingface.co/moonshotai/Kimi-K3), checked 2026-11-03. MI355X GPU memory and bandwidth are public [AMD specifications](https://www.amd.com/en/products/accelerators/instinct/mi350/mi355x.html). Rack density, electrical / thermal envelopes, prices, room sizes and traffic assumptions are editable planning inputs.

The model excludes KDA recurrent state and uses an FP4 storage approximation. No matching Kimi K3 / MI355X benchmark calibration is applied. The existing UBB standard-envelope advisory warnings are retained for review. The planning envelopes preserve existing design capacity and the original hall equipment layout; they do not automatically move central plant or network equipment into the hall 3D model. UPS battery groups remain distinct from the scenario's separate BESS. All 3D geometry uses AIDC original / procedural assets.

Try **Site → Space design**, **Site → Facility assets**, **Network → Cable schedule**, **Workload**, then **Power → Virtual operations**. In Facility assets, use the equipment palette to place quantities or drag its blue placement button onto the plan. Open **Observations & history** to preview the synthetic observations and explicitly import them to inspect a UPS temperature above 40 °C, SOC within its user range and an old cooling-plant value. File observations and synthetic data remain separate. [observations.json](observations.json) is a fixed-date synthetic bundle (2026-11-05); its values will correctly become stale as time passes. See [the workspace guide](../../docs/guides/EXPERT-WORKSPACES.md) for exchange formats and simulation limits.

The 2026-11-06 template uses eight 4U liquid-cooled nodes per rack. Four-node saved projects remain unchanged. Use **rack details → Edit rack configuration** to copy a configuration, change server count/frame size and apply it to one rack or every rack using the same source. The generic node power, coolant flow and liquid capture remain planning estimates.
