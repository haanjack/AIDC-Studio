# AIDC Studio 0.1.4

## Configure the racks you plan to install

Choose a GPU, then choose the server manufacturer and rack configuration. General-purpose planning racks are available alongside configurations based on Dell, HPE, Supermicro, Lenovo and NVIDIA hardware. The rack preview follows the selected model. In the scalable unit editor, switch between GPU, CPU and storage racks to check the equipment they contain.

## Lay out a Rubin and Groq inference hall

The new example places four Vera Rubin NVL72 racks with 288 GPUs and two Groq 3 LPX racks with 512 LPUs, along with CPU, all-flash storage and management racks. The example uses a planning ratio. Workload estimates cover Rubin GPU inference. LPX participates in layout, cabling, power and cooling. [Cluster references](CLUSTER-REFERENCES.ko.md)

## Inspect hardware and connections in 3D

GB300 and Vertiv XDU2300 can show close-range detail from their SimReady OpenUSD exteriors. The graphics settings control how many nearby assets are shown in detail. Helios shows the rear UALoE cartridges, and the rack-top access option puts the scale-out leaf and management switches in the compute racks.

The XDU2300 model connects hall piping at the top flanges. The liquid network uses Vertiv’s published dual-pump operating point. [Asset credits](../../apps/web/public/assets/CREDITS.json) · [Liquid cooling model](LIQUID-COOLING-MODEL.ko.md)

[한국어 변경 사항](RELEASE-0.1.4.ko.md) · [Packages and installation](../../tools/release/README-RELEASE.md)
