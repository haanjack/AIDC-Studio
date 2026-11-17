# AIDC Studio — native release package

Self-contained web app + API server: the web bundle is prebuilt, the server is precompiled JavaScript and the
production dependencies are bundled. Only [Node.js 24](https://nodejs.org) is required on the target host — no
npm install, no build tools, no Docker. Same layout as the official container image.

## Windows / Linux — desktop edition (recommended)

`aidc-studio-<version>-desktop-win64-setup.exe` (or `-desktop-win64-portable.zip` / `-desktop-linux64.tar.gz`)
is a **fully standalone Electron app**: the Chromium runtime and Node 24 ship inside, so *nothing* — not even
Node.js — has to be installed. One window, no browser UI, server log in `%APPDATA%\AIDC Studio\server.log`
(Linux: `~/.config/AIDC Studio/server.log`). Projects go to the OS data folder — `%APPDATA%\AIDC Studio\data\projects`
on Windows, `~/.local/share/AIDC Studio/data/projects` on Linux (XDG; earlier builds' `~/.config` data is moved
there automatically on first launch) — and survive reinstalls. On Linux, extract
and run `aidc-studio-desktop/aidc-studio` (execute bits are already set in the archive).

**Project folder**: *AIDC Studio → Change Project Folder…* (app menu) opens a native folder picker — or use
*Storage…* in the project dropdown. The choice is stored in `data/settings/data-dir.json` and applied by an
automatic server restart inside the app (the window reloads). Existing projects are not moved.

## Native Godot graphics

Project editing uses the desktop app's Electron window. High-fidelity 3D uses a separate native Godot
window, opened from **3D analysis → Godot**. This renderer runs directly on the GPU and has Normal,
High, internal 3D resolution and Compatibility controls. This does not establish reference-video
quality parity. The native bridge transfers project geometry/materials and solved CFD/what-if
fields with case/input identity. Particle playback has pause, speed and density controls; numerical
fields and presentation colours remain separate. Unlocated ports, unresolved breakouts and schematic
upper cable routes are diagnostics, and the current exterior assets are generic planning models.

To include the engine in a desktop distribution, set `AIDC_GODOT_BUNDLE_WIN` or
`AIDC_GODOT_BUNDLE_LINUX` to the corresponding Godot binary before running the release builder.
Place Godot's official `LICENSE.txt` and `COPYRIGHT.txt` beside that input binary. The builder copies
the binary and both notices into the packaged app and records its SHA256 in `native-runtime.json`.
It omits development `.godot` and Python caches. The binary is an explicit local build input and is
not committed to this repository. Without a bundled binary, configure `AIDC_GODOT_BIN` on the
target PC. macOS packaging and execution have not been verified.

```powershell
$env:AIDC_GODOT_BUNDLE_WIN = 'C:/tools/Godot/Godot_v4.7.2-stable_win64.exe'
npm run release -- --platform win --edition desktop
```

Closing the desktop app asks its local server to close the owned Godot process before exiting.
Desktop tests can set `AIDC_DESKTOP_USER_DATA` and `AIDC_DATA_DIR` to isolated absolute folders;
ordinary installations keep the default user data location.

Some managed Windows PCs require an approved Authenticode signing/allowlisting process for a
custom application executable. The current unsigned portable build was created and its contents
verified, but this PC's Device Guard blocked that packaged executable. Development Electron +
Godot execution passed. Packaged end-to-end execution is not claimed for that blocked build.

## Windows — installer

Run `aidc-studio-<version>-setup-win64.exe`:

- installs to `C:\Program Files\AIDC Studio` (a per-user install without administrator rights is offered too),
- creates **Start Menu** and (optionally) **Desktop** icons,
- registers in *Apps & features* with a clean uninstaller,
- checks that Node.js 24 is present and points to <https://nodejs.org> when it is not.

Clicking the icon opens the app in its **own window** (no tabs, no address bar — Chromium app mode) plus a
console window (the server log). Close the console (or Ctrl+C) to stop the server; `AIDC_OPEN=tab` in the
launcher switches to a normal browser tab instead. The web app is an installable PWA: in the app window's
⋮ menu (or the browser's install icon) choose *Install app* to get a direct Start Menu entry.
Uninstalling keeps your projects in `data\`.
## Windows — portable .zip

Extract `aidc-studio-<version>-win64.zip` and double-click `start.bat`. Everything (including `data\`) stays
inside the extracted folder.

## Linux — install.sh

```sh
tar xzf aidc-studio-<version>-linux64.tar.gz
cd aidc-studio
sh install.sh          # asks for sudo: app → /opt/aidc-studio, launcher → /usr/local/bin/aidc-studio
```

This adds an **AIDC Studio** entry to the applications menu — it opens the app in its own window (Chromium
app mode when Chrome/Chromium/Edge is installed, otherwise a browser tab) plus a terminal with the server log.
Ctrl+C in the terminal stops the server. Live data goes to
`~/.local/share/aidc-studio` (XDG), so it survives reinstalls. Remove with `sudo sh /opt/aidc-studio/uninstall.sh`
(add `--purge` to also delete the data).

## Configuration (environment variables)

The server listens on localhost by default. For access from another computer:

```sh
sh start.sh                              # http://localhost:8787
sh start.sh --remote                     # http://<server-IP>:8787
sh start.sh --remote --port 9000          # http://<server-IP>:9000
sh start.sh --host 192.168.50.75          # bind a specific local interface
# After install.sh, the installed command accepts the same options:
aidc-studio --remote
```

Windows portable: `start.bat --remote`. CLI `--host` / `--port` override `HOST` / `PORT`;
`--remote` overrides `HOST`, and an explicit `--host` overrides `--remote`.
Remote mode enables network listening; a public internet URL and HTTPS require separate routing/hosting configuration.

| variable | default | meaning |
|---|---|---|
| `PORT` | `8787` | HTTP port |
| `HOST` | `127.0.0.1` | bind address; `--remote` selects `0.0.0.0` |
| `AIDC_DATA_DIR` | see below | project store (versions / locks / trash / catalog live in sibling folders) — beats the stored setting |

Project folder precedence: the `AIDC_DATA_DIR` environment variable (Docker, `install.sh` system installs)
→ the stored setting `data/settings/data-dir.json` (editable from the app: *Storage…* in the project dropdown,
applied on the next server start — the desktop edition restarts automatically) → the default `<package>/data/projects`
(desktop edition: the OS app-data folder). Changing the folder never moves existing projects.

| `AIDC_PUBLIC_ASSETS` | `apps/web/dist/assets` | 3D model / thumbnail root served under `/assets/` |
| `AIDC_WEB_DIST` | `apps/web/dist` | web app root |
| `AIDC_OPEN` | – | `1` opens the app in its own window (Chromium `--app`, fallback: default browser) once the server is listening — set by the launchers; `tab` forces a plain browser tab |
| `AIDC_SEED` | `1` | set `0` to skip seeding the reference project on an empty store |

Data location defaults — one rule: portable packages keep data inside the folder, installed apps use the OS
data folder. Portable server .zip / .tar.gz → `<package>/data/projects`; Linux install.sh → `~/.local/share/aidc-studio/projects`;
desktop edition → `%APPDATA%\AIDC Studio\data\projects` (Windows) / `~/.local/share/AIDC Studio/data/projects` (Linux, XDG).

## What is inside

```
apps/web/dist/     prebuilt web app (served at /, models under /assets/)
apps/server/src/   precompiled server (plain ESM JavaScript, .ts file names kept for path resolution)
engines/           Godot / Unreal export templates
node_modules/      @aidc/server production dependencies (pure JavaScript)
data/              created at first start (live project data; data/settings stores the folder override)
install.sh         Linux system installer (menu icon + command)
```

Not included (development only): TypeScript sources, Vite/Vitest/tsx/esbuild, the Python asset pipeline
(`tools/asset-pipeline`) and the test suite — see the repository's README for the development setup.

## Licences

Apache-2.0 (see `LICENSE`, `NOTICE`, `TRADEMARKS.md`). Third-party licences: `THIRD_PARTY_NOTICES.md` and
`apps/web/dist/THIRD_PARTY_NOTICES.txt`.

## Building release targets

`npm run release` builds the server and desktop editions for Windows x64 and Linux x64.
Choose `--platform win|linux|all` and `--edition server|desktop|all` to narrow the targets.
Windows portable ZIPs can be built on Linux; Windows setup executables require Inno Setup 6 on a Windows host.
Use `--require-installers` for release jobs so a missing compiler fails the build. `AIDC_ISCC` can point to the compiler.
`ELECTRON_CACHE` selects the Electron download cache.

```sh
npm run release -- --platform win
npm run release -- --platform win --require-installers  # on Windows
npm run release -- --platform linux
node tools/release/smoke-release.mjs                   # after building both editions for the host OS
```

The **Windows release** workflow runs manually or on `v*` tags. A manual run without
`release_tag` uploads the server ZIP, desktop portable ZIP, both setup executables, and checksums
as a workflow artifact. Tag runs, or manual runs with an existing `release_tag`, attach the four
packages and `WINDOWS-SHA256SUMS` directly to that GitHub release, avoiding Actions artifact
storage quotas. Create the release draft before the attachment step. The workflow verifies that
the checkout matches the source tag; it does not publish the draft.

The workflow checks the packaged server with system Node and with the desktop's bundled Node
runtime on Windows, and silently installs the desktop package to a temporary folder. This does
not certify native UI or GPU behavior.

Legacy `--only win` / `--only linux` still select just the server edition; `--only desktop` selects both desktop targets.
