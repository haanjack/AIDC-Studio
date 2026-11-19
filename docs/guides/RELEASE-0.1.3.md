# AIDC Studio 0.1.3

Open the hall model across the full app window, inspect a rack alongside its floor plan, and export port-level cable schedules from larger projects.

## Workspace and layout

- **Full-window 3D.** Open the 2D plan beside the scene and select a rack to see it in both views. Press `Esc` to close the layer controls first.
- **Consistent manual placement.** The 2D plan and the 3D scene check the same hall boundaries, keep-outs and equipment overlaps when you move a rack.
- **Mixed scalable units.** Place different SU types in one hall and review their equipment and network boundaries. Assign indoor and outdoor facility assets to the relevant power and cooling systems.
- **Rack and hall geometry.** Return hoses route around cable collectors on raised or rotated racks. Large hall builds reuse manifold geometry for racks with the same layout.

## Simulations and exports

- Use the workload schedule to drive hourly electrical demand and heat balance. An unresolved outdoor cooling assignment now stops flow in the affected circuit. The energy study shows the connection warning and the unremoved heat.
- Server-generated deployment ZIPs for large projects include a port-level cable CSV with a label for each end. The 129,024-GPU Helios sample produced 2,206,632 rows in testing.
- Offline deployment ZIPs contain cable runs and quantities. Large-project IP files cover switch addresses and address blocks. Port-level topology, NOS configurations and link acceptance files are outside the large-project bundle.
- External-engine ZIPs include catalogue GLBs when the project references them and the asset manifest allows redistribution.

## Linux x86-64 downloads

| Asset | How to use it |
| --- | --- |
| `aidc-studio-0.1.3-desktop-linux64.tar.gz` | Extract the archive and run `aidc-studio-desktop/aidc-studio`. |
| `aidc-studio-0.1.3-linux64.tar.gz` | With Node.js 24 installed, extract the archive and run `sh start.sh`. |
| `SHA256SUMS` | Verify the Linux archives. |
| `aidc-studio-0.1.3-workspace-demo.webm` | Watch a silent recording of the 2D and 3D workspace in use. |

The test suite reported 1,999 passes and two skips. We started the extracted Linux server and opened a project in the packaged Electron app.

[한국어 변경 사항](RELEASE-0.1.3.ko.md) · [Packaging and installation](../../tools/release/README-RELEASE.md)
