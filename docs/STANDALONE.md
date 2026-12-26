# Standalone Distribution

## Status

Standalone packaging is designed but is not yet part of the release build. The supported deployment today is the Fastify server plus the Vite-built web application, run directly with Node.js or through Docker.

This document defines the target behaviour and recommended packaging architecture for a desktop-like distribution that does not require users to install Node.js or npm.

## Required behaviour

A standalone build must preserve the complete server-backed application:

- project storage and project administration;
- automatic and named version history;
- advisory edit locks and optimistic save conflicts;
- server-side export ZIPs and document generation;
- server-side thermal jobs where enabled;
- optional local-LLM proxy and server-side API-key storage;
- all generic public assets and exporter templates;
- a stable browser origin so browser settings and offline recovery remain available across restarts.

Opening `index.html` through `file://` is not sufficient because the application uses module scripts, workers, API endpoints, and origin-scoped browser storage.

## Recommended package shape

The preferred distribution is one signed launcher per supported operating system and architecture. The launcher contains or accompanies:

1. the bundled Fastify server;
2. the built web application;
3. the public generic models and credits;
4. engine/export templates;
5. a writable per-user data directory;
6. a small bootstrap that starts the loopback server and opens the default browser.

A Node.js Single Executable Application (SEA) is the preferred implementation when the selected Node.js release supports the required module format, worker loading, embedded assets, and target platform. A packaged Node runtime plus bundled application directory is the fallback. Electron or Tauri should be introduced only for a concrete native-window, kiosk, file-association, or GPU-compatibility requirement.

## Runtime layout

```text
standalone launcher
├── server bundle
├── web application assets
├── generic GLB/USD assets and credits
├── export templates
└── bootstrap
    ├── resolves the user data directory
    ├── binds to 127.0.0.1 by default
    ├── chooses or validates the configured port
    ├── starts the HTTP server
    └── opens the default browser unless disabled
```

## Data directories

Default writable locations should follow operating-system conventions:

| Platform | Default location |
|---|---|
| Linux | `$XDG_DATA_HOME/aidc-studio`, or `~/.local/share/aidc-studio` |
| Windows | `%APPDATA%\AIDC Studio` |
| macOS | `~/Library/Application Support/AIDC Studio` |

`AIDC_DATA_DIR` should override the default. Application binaries and embedded assets must remain read-only; projects, versions, settings, logs, and generated outputs belong in the writable data directory.

## Build design

1. Build the web application with the existing Vite configuration.
2. Bundle the server entry and dependencies for the selected Node.js runtime.
3. Bundle the thermal worker separately; do not rely on source-file URLs after packaging.
4. Collect the web build, generic public assets, engine templates, notices, and credits through an explicit allowlist.
5. Embed those files in the executable or place them in a signed, versioned resource directory.
6. Implement a read-only asset provider for static web and export files.
7. Resolve all writable paths from the per-user data root.
8. Bind to loopback by default and retain a stable configured origin.
9. Produce platform-specific signed artifacts in CI.
10. Run application, export, persistence, worker, licence-notice, and publication-boundary smoke tests against the packaged result.

## Known packaging constraints

- Server code and dependencies must use a module format supported by the chosen SEA or bundler path.
- Worker entry points and dynamic imports must be pre-bundled or loaded from extracted resources.
- Exporters currently read some templates and model files from disk; a standalone build must route those reads through embedded resources or a versioned extraction cache.
- Native code signing and notarisation differ by platform and cannot be treated as a post-release detail.
- Browser storage is origin-scoped. Randomising the port on every launch can make local settings appear lost.
- Server-side thermal is optional for interactive use because the browser worker already supports CFD-lite, but package parity should be an explicit release decision.

## Configuration

| Setting | Behaviour |
|---|---|
| Host | `127.0.0.1` by default; use an explicit LAN bind only when sharing is intended |
| Port | Stable configured port, default `8787`; allow an override through `PORT` |
| Data directory | OS-specific user profile; override through `AIDC_DATA_DIR` |
| LLM endpoint | `LLM_BASE_URL`, `LLM_MODEL`, and `LLM_API_KEY`, or Preferences → AI connection. A key belongs to the full base URL it was configured for. |
| External model endpoint | Use HTTPS. To set an external URL in the app, enable `LLM_ALLOW_REMOTE=1` on the AIDC server. Setting an HTTPS `LLM_BASE_URL` directly also opts in to that specific address. |
| LAN protection | Set `AIDC_SHARED_SECRET` to use AI routes from another machine. Open the app from the same origin as its API. |
| Browser launch | Enabled by default; provide a `--no-open` option |

**Test connection** generates a short reply with the draft settings. Select **Save** to make the draft active. The assistant asks for confirmation before sharing project context with a model server on another machine.

The Ollama shortcut checks the local server on port `11434` or the port in a loopback `OLLAMA_HOST`. Install a model with completion support. The model list excludes embedding-only models and known cloud aliases. [Ollama API compatibility](https://docs.ollama.com/api/openai-compatibility)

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

## Release targets

Initial targets should be selected according to actual users and signing availability. A practical starting set is Linux x64, Windows x64, and macOS arm64. Each target should be built and tested on its native CI runner unless the packaging tool explicitly guarantees cross-target output.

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
