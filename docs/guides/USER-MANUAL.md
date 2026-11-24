# AIDC Studio user manual

Start with an example project, change the layout and workload, and review the results. Open **Home → Tutorial** for a guided first project with two AMD Instinct MI355X racks. **? → User manual** opens the walkthrough below. [Design workflow and modelling scope](DESIGN-WORKFLOW.ko.md)

## 1. Open an example project

1. Click the **AIDC Studio** logo to go Home, then choose **Example project**.
2. Select a **GPU model** and **GPU count**. Check the server and rack counts and follow the source link to see the basis for the sample. Use the 72-GPU GB300 NVL72 project for this walkthrough.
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

## 4. Save and export

1. Use **Back** to return to the workspace and check **Overview** for errors or warnings. Click **Save project** in the top bar.
2. Find engineering sheets in **Drawings** and reports or deployment ZIPs in **Documents**. Set output language and drawing units under **Settings → Project**.
3. To keep a separate editable copy, use **Save project JSON**. You can load the downloaded `.aidc.json` with **Open project file** on Home.
