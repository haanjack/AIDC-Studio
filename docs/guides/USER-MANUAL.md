# AIDC Studio user manual

Plan a hall, review its layout and network, then see how it handles a workload or an outage. Open **Help (?) → User manual** to follow the steps alongside the app. [한국어](USER-MANUAL.ko.md) · [Feature guide](USER-MANUAL-FEATURES.md) · [Reference](USER-MANUAL-REFERENCE.md)

## 1. Open an example project

1. Select the **AIDC Studio** logo to go Home. On Home, select the logo again to return to the open project. Choose **Tutorial** for a guided exercise with two compute racks, or choose **Example project** to pick the equipment and scale.
2. Check the estimated server and rack counts before you create the project. The cited reference describes the equipment or the cluster assumptions used in that example.
3. Create the project and choose an equipped hall under **Data halls**. Use **Recent projects** to resume a design, or **Create a copy from a file…** to load a design that was exported to a file. On Home, the arrow keys move through the project list, **N** starts a project and **O** opens a file.

The tour covers rack placement, inference, power, cooling and network failures. [Watch the English walkthrough](https://haanjack.github.io/en/aidc-studio/?video=studio-tour) · [Layout and rack design (video)](https://haanjack.github.io/en/aidc-studio/?video=planning) · [Project overview](https://github.com/haanjack/AIDC-Studio/blob/main/docs/images/manual-overview-en.jpg)

## 2. Review the hall and layout

Start with a copy of the example. Change one aisle width while keeping the equipment count fixed so you can compare the two plans.

1. In **Site and spaces**, confirm the hall dimensions, clear height and IT power budget. Climate and utility settings apply to the project.
2. Open **Layout → Review plan**. Review installed equipment and the proposed layout separately. If you change racks per row or the pod count, check the new GPU total and any clearance or cable warnings.
3. Select **Calculate layout proposal**, then **Preview in 3D** to inspect it first. Select **Apply proposal** to update the design, or **Discard proposal** to keep the original.
4. Open **3D view → Show with 2D**. Select a rack on the plan to locate the same equipment in 3D and open its inspector. Use **Back** to return to the editor.

[Watch the floor plan and 3D rack walkthrough](https://haanjack.github.io/en/aidc-studio/?video=planning) · [Linked plan and 3D view](https://github.com/haanjack/AIDC-Studio/blob/main/docs/images/manual-layout-en.jpg)

## 3. Run workload and infrastructure studies

1. In **Workload**, select an inference job or add one from a template. Review the model, input and output lengths, request rate and latency targets in the job settings.
2. In **Simulations → Workload performance**, check estimated performance against your targets and the capacity of the placed cluster. When the workload uses separate prefill and decode pools, review the suggested server counts before applying them. [Workload settings](https://github.com/haanjack/AIDC-Studio/blob/main/docs/guides/USER-MANUAL-FEATURES.md#workload)
3. Open **Placement and storage → Storage network scenarios** within workload performance to study checkpoint transfers, dataset reads or KV cache offload. Enter the available link and storage throughput for your design. [Storage network scenarios](https://github.com/haanjack/AIDC-Studio/blob/main/docs/guides/USER-MANUAL-FEATURES.md#storage-network-scenarios)
4. Use **Air and temperature** to review rack inlet temperatures and solver convergence before opening the 3D result. Use the liquid hydraulics and power and heat balance studies to check the coolant path and facility demand.

[Workload simulation (video)](https://haanjack.github.io/en/aidc-studio/?video=workload-power) · [Airflow (video)](https://haanjack.github.io/en/aidc-studio/?video=cooling) · [Spine and CDU outages (video)](https://haanjack.github.io/en/aidc-studio/?video=what-if)

### Compare throughput and power

For a disaggregated DeepSeek-R1 workload, open **Fixed-load P/D comparison** and select **Compare P/D counts**. Compare energy per million output tokens across splits with the same GPU budget. After applying a candidate, return to the configured request rate and check latency targets and **P/D token production**. See **Feature guide → Workload** for the full comparison.

### Rehearse a CDU outage

1. Select a liquid-cooled hall with a connected cooling distribution unit (CDU). The tutorial's two-rack project works for this exercise. Open **Simulations → Power failures and operations → Outage and maintenance rehearsal**.
2. Select the CDU and confirm the shutdown and recovery times. Click **Add example jobs**, then **Run rehearsal**.
3. Compare available GPUs and return temperatures through recovery. In the job table, compare wait times during normal operations and the rehearsal. Use **Results JSON** to save the inputs and time series.

[Rehearse a CDU outage (video)](https://haanjack.github.io/en/aidc-studio/?video=what-if) · [Outage rehearsal results](https://github.com/haanjack/AIDC-Studio/blob/main/docs/images/manual-rehearsal-en.jpg)

## 4. Save and export

1. In **Overview → Design validation results**, review errors and warnings. Use a finding's link to inspect the related equipment or workload. Select **Save project** in the top bar.
2. In **Documents**, enter **cable CSV** in **Search deliverables** and select **CSV** next to the cable schedule. Use **Drawings** for engineering sheets. **Settings → Project** holds the output language and drawing units.
3. Select **Save project JSON** for a separate editable copy. On Home, use **Create a copy from a file…** to open the downloaded .aidc.json file as a new project copy.

[Cable CSV search](https://github.com/haanjack/AIDC-Studio/blob/main/docs/images/manual-exports-en.jpg)

### Find a setting from an assistant answer

Ask “Where do I change the output language?” in the assistant and select **Show on screen**. It opens **Settings → Project** and highlights **Output language**. The built-in help can answer this question with no model connection. To change the app's interface language, use **Settings → General → Screen language**. [Highlighted output language setting](https://github.com/haanjack/AIDC-Studio/blob/main/docs/images/manual-assistant-en.jpg)

## License and video assets

The current source is available under the [Apache License 2.0](../../LICENSE). Existing installers retain their accompanying terms. See the [third-party notices](../../THIRD_PARTY_NOTICES.md) for components and equipment models and the [media notices](https://github.com/haanjack/AIDC-Studio-Media/blob/main/NOTICE) for demos and screenshots.
