# AIDC Studio user manual

Use an example project to inspect a hall, review a layout proposal, and run workload and infrastructure simulations. Each step tells you what to check before moving on. In the app, open **? → User manual** to follow along.

## 1. Open an example project

1. Click the **AIDC Studio** logo to open Home. Choose **Example project**.
2. Under **GPU model**, choose **NVIDIA GB300 NVL72**, **NVIDIA DGX B300**, or **AMD Instinct MI355X**. Use **GPU count** to select a scale from the vendor reference. Check the server and rack counts and the source link below. Use the 72-GPU GB300 NVL72 example for this walkthrough.
3. Enter a project name and create the project. To use an existing design, select it under **Recent projects** or use **Open project file**.
4. **Check** that the project name appears in the top bar and the **Data halls** tabs appear above the workspace. Use the hall that contains equipment for this walkthrough.

Change the interface language under **Settings → General → Screen language**. The in-app manual follows this setting.

## 2. Check the hall constraints

1. Select the populated **Data halls** tab and open **Site → Site settings**.
2. Read the selected hall's dimensions, clear height, IT power budget, and cooling limits. Site climate and utility inputs apply across the project.
3. **Check** that the name on the hall settings card matches the tab. Use this name to identify the layout proposal and thermal results later.

## 3. Calculate and apply a layout proposal

1. In **Layout → Review plan**, check the target hall, compute platform, equipment count, and supporting equipment. For this walkthrough, use **Build to scale** and click **Calculate proposal**.
2. Read the proposed dimensions, equipment count, changes to power and cooling limits, and warnings. Click **Preview in 3D** to inspect equipment positions, then close the preview.
3. Click **Apply proposal** when satisfied with the layout. Use **Configure** to change the inputs. If you selected **Fit current hall**, use **Compute candidates** and then **Review proposal** on the candidate you want.
4. **Check** the hall's equipment list under **Edit equipment**. If the plan is hidden, click **Show 2D**. Use **Undo** in the top bar to reverse the application if needed.

## 4. Change one workload input

1. Open **Workload → Select a job** and select an inference job. If the list has none, select an inference example template and click **Add**. Check the analysis cluster and the number of accelerators placed.
2. Under **Edit conditions**, note the current **Request rate**. Open **Estimated results** to check GPU demand and memory fit.
3. Double the request rate, press Enter to apply it, and return to the results. GPU demand is displayed as a whole number. If the two values match, increase the request rate enough to see a difference. Restore the rate you want after comparing.
4. **Check** how the demand compares with the placed cluster's capacity. Use **Model preset** or **Edit model structure** to try a different model. Find comparable measurements under **Measurement & calibration** when tuning performance.

## 5. Inspect a power path

1. In **Power**, find **Supply paths and failure scenarios**. Check the power delivered to racks under **Normal**.
2. Select **Loss of a utility feed** and compare the supply state. Use **Show in 3D** to inspect the paths in the hall.
3. **Check** that the 3D analysis window shows the power paths for the selected scenario. Close it to continue.

## 6. Run a cooling simulation

1. In **Cooling**, find **Airflow & thermal simulation (CFD-lite)**. Check that the hall named on the run button matches the hall from step 2.
2. Run the analysis. When it finishes, check rack inlet temperatures and whether the solver converged.
3. Open the thermal result in 3D. Use **Show with 2D** to locate a warm area on the plan.
4. **Check** that the hall name and temperature legend are visible. Use **PNG** to save the view or **GLB** to save the hall model.

## 7. Save and export

1. Close the analysis window and click **Save project** in the top bar. Check errors and warnings in **Overview**.
2. Inspect the sheets in **Drawings**. Use **Documents** for the design report or deployment bundle. Set the output language and drawing units under **Settings → Project**.
3. Use **Save project JSON** to download an editable copy.
4. **Check** that the downloaded filename ends in **.aidc.json**. You can reopen it with **Open project file** on Home.
