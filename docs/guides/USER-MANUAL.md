# AIDC Studio user manual

Start with an example project and see what changes when you adjust its layout or workload. **Home → Tutorial** walks you through an AMD Instinct MI355X design with two racks. You can also keep these instructions open in the app under **? → User manual**. [Design workflow and modelling scope](DESIGN-WORKFLOW.ko.md)

## 1. Open an example project

1. Click the **AIDC Studio** logo to go Home, then choose **Example project**.
2. Choose **GB300 NVL72** and **72 GPU** for this walkthrough. Review the server and rack counts before creating the project. The source link lists the reference design.
3. Name and create the project. To continue an existing design, choose **Recent projects** or **Open project file**.
4. Check the project name in the top bar and select a **Data halls** tab that contains equipment.

Change the app and manual language under **Settings → General → Screen language**.

## 2. Review the hall and layout

1. In **Site and spaces**, check the selected hall's dimensions, clear height and IT power budget. Climate and utility settings apply to the project.
2. In **Layout → Review plan**, check the hall and equipment quantities. Changing the racks per row or the pod count in **Configure** also changes the GPU count.
3. Choose **Build to scale → Apply layout settings** to update the layout. To check the proposed dimensions and warnings first, use **Prepare layout preview** and then **Apply proposal** once you are ready.
4. Open **3D view → Show with 2D** and click a rack on the plan. The same rack is highlighted in 3D and its details open beside the scene. If the layer controls are open, press `Esc` once to close them and again to return to the editor.

## 3. Run workload and infrastructure studies

1. In **Workload**, select an inference job and note its request rate. Add an inference template if there is no job yet.
2. Double the request rate and revisit the estimated results in **Simulations**. Compare the GPU requirement with the capacity of the placed cluster. GPU demand is rounded to whole devices, so try a larger increase if the result stays the same. Restore the request rate you want when you are finished.
3. Open **Simulations → Power failures and operations**. Compare a utility-feed loss with normal operation, then open the power paths in 3D.
4. Open **Simulations → Air and temperature**. Check the hall name and run the solver. Review rack inlet temperatures and convergence before opening the thermal field in 3D. The simulation menu also contains the liquid flow and power-and-heat studies.

### Rehearse a CDU outage

1. Open a separate **AMD Instinct MI355X** example with **128 GPU**. Choose its hall, then open **Simulations → Power failures and operations → Outage and maintenance rehearsal**.
2. Check the CDU, outage duration and recovery settings. Click **Add example jobs** to include two jobs in the comparison, then choose **Run rehearsal**.
3. Read the GPU capacity and return temperature charts. Scroll to the job results to compare wait times under normal operation and during the outage. Use **Results JSON** to keep the inputs and time series.

[Watch the walkthrough recorded in v0.1.8](https://github.com/haanjack/AIDC-Studio/blob/main/docs/media/v0.1.8-walkthrough-en.mp4)

## 4. Save and export

1. Use **Back**, then open **Design validation results** in **Overview** to check errors and warnings. The validation indicator in the top bar opens the same results from other pages. For a finding tied to a specific workload, choose **View workload results** to open that workload. Click **Save project** in the top bar.
2. Open **Documents** and type `cable CSV` into **Search deliverables**. Click **CSV** beside the cable schedule. Use **Drawings** for engineering sheets and **Settings → Project** for the output language and drawing units. [Cable CSV search example](https://github.com/haanjack/AIDC-Studio/blob/main/docs/images/v0.1.8-exports-en.png)
3. To keep a separate editable copy, use **Save project JSON**. You can load the downloaded `.aidc.json` with **Open project file** on Home.
