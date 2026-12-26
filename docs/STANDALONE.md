# Desktop distribution

AIDC Studio ships as a desktop app for Windows, Linux and macOS. The Electron shell starts the local API on loopback and owns its lifetime. The web renderer, background workers and MCP entry point ship together. See [desktop packages and build commands](../tools/release/README-RELEASE.md).

## Project handoff

Export project JSON and send it to the reviewer. **Create a copy from a file…** imports an independent project. Agree on a revision to use before continuing edits. Keep the application data folder for local history.

## Configuration

Use **Preferences** for the project folder, AI connection and local MCP sharing. Local AI can use a separately configured model endpoint. Keep model credentials on the local machine.

[Local MCP](guides/USER-MANUAL-FEATURES.md#local-mcp) runs on the desktop or a local Node.js 24 installation. Launch the client on the same computer, under the same OS account. Keep `/api/mcp` off reverse proxies. The client starts a stdio process which reads only the published fields through an authenticated loopback connection. No AIDC server key is needed in the client config. The temporary locator and any explicitly persistent copy live under `mcp` in the desktop profile or `~/.aidc-studio/mcp` for Node, keyed to the project directory. Keep this location private. Stop persistent sharing before moving the project directory or deleting the original design.

### Preview design settings over MCP

Read `settings` and `snapshotId` from `aidc_design`. Call `aidc_preview_setting` with the snapshot ID and either a single English or Korean `request` such as “Set IT budget to 1.5 MW” or a structured pair such as `"setting": "itPowerBudgetKW", "value": 1500`. For multiple targets pass the zero-based `index` listed in the snapshot. Natural-language commands number workloads and SUs starting at 1. Refresh older snapshots without settings.

The tool returns a preview without writing or running simulations. Select the same hall and SU in the editor and submit `reviewCommand` to review current values before applying. GPU model changes go to the SU draft.

### Preview SU changes over MCP

Call `aidc_design` first. Select a definition in `hall.scalableUnits` and pass its zero-based `unitIndex` when more than one is present. Send one absolute quantity to `aidc_preview_su_change` per call.

```json
{
  "snapshotId": "<snapshotId returned by aidc_design>",
  "unitIndex": 0,
  "setting": "units",
  "value": 4
}
```

| Setting | Scope | Integer range |
| --- | --- | --- |
| `units` | Instances of the selected SU | 1–400 |
| `computePerUnit` | Compute racks per instance | 1–4,000 |
| `storagePerUnit`, `cpuPerUnit`, `managementPerUnit` | Service racks per instance | 0–100 |
| `storageShared`, `cpuShared`, `managementShared` | Service racks shared by the hall | 0–100 |

The editor and stdio tool share [quantity, pod and CDU checks](../packages/core/src/planning/suHarness.ts). Report `before` and `after` for the selected plan separately from `installedHallGpus`. Each preview starts from the published snapshot. No simulation runs. On `invalid`, inspect `reason` and ask for a revised target. On `refresh-snapshot`, refresh the share in the app and call `aidc_design` again. For `preview`, the user can paste `reviewCommand` into the app assistant to recalculate against the selected draft and confirm the edit. The stdio process never calls the configured model or writes to the project.

## Release acceptance criteria

A standalone artifact is ready only when it can:

- start without a system Node.js/npm installation;
- retain projects and settings across upgrades;
- create, save, version, compare, restore, and export a project;
- run browser CFD-lite and the selected server thermal path;
- generate documents, drawings, and deployment ZIPs;
- serve every public asset with the correct content type;
- pass the licence-notice and publication-boundary checks;
- bind only to loopback by default;
- uninstall without deleting user project data unless explicitly requested.
