# AIDC Studio — native release package

Each archive contains the built web app, compiled server and production dependencies. The server edition
runs on Node.js 24. The desktop edition includes Electron and its Node.js runtime.
Compare the SHA-256 hash of your download with the digest GitHub lists for that package on the
[release page](https://github.com/haanjack/AIDC-Studio/releases/latest).

## Check for updates

Open **Settings → About** to see the installed version and the files for your edition and operating system.
**Check for updates** reads the latest GitHub release. For a private release, open GitHub from that panel and
sign in with an account that has repository access. A server administrator can set `AIDC_RELEASE_READ_TOKEN`
to a read-only, repository-scoped credential to show the latest release and its matching files inside the app.
The server uses the credential for release metadata. Downloads open in your browser.
Before replacing a package, stop the running app and back up the active data directory. Keep the
previous installer or archive until you've reopened a project in the new version. To roll back, stop the
new version, reinstall or reopen the previous package, and point it at the backup if the data has changed.

## Windows / Linux — desktop edition (recommended)

Open the Windows setup executable or extract the Windows portable ZIP or Linux tarball. On Linux, run
`aidc-studio-desktop/aidc-studio`. Electron opens a single app window and starts the server on loopback.
The server log and projects are stored in Electron’s user-data folder, typically `%APPDATA%\AIDC Studio`
on Windows and `~/.config/AIDC Studio` on Linux. The projects are under `data/projects` in that folder.

To use a different project folder, set `AIDC_DATA_DIR` before launching the app. Keep your existing
projects in their current folder or copy them to the new location.

## macOS — desktop and server

Download the desktop ZIP for your Mac: `macos-arm64` for Apple silicon (M-series) or `macos-x64`
for Intel. Extract it and move **AIDC Studio.app** to Applications. Node.js is included. Projects and
the server log live under `~/Library/Application Support/AIDC Studio`.

The app is ad-hoc signed and has not been notarized by Apple. If macOS blocks the first launch,
see [Apple's instructions for opening an app from an unidentified developer](https://support.apple.com/en-us/102445).

The macOS server tarball works with either architecture. Install Node.js 24, extract the tarball,
and run `sh start.sh` from the `aidc-studio` folder.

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
the binary and both notices into the packaged app and records its SHA256 and SHA512 in `native-runtime.json`.
It refuses a file that is not an executable of the platform — the other platform's build, an ARM64 or
32-bit build, a truncated download, or Godot's `_console.exe` launcher (which only starts the real
executable) — so the build fails there instead of shipping a native view that cannot start.

To check the input against the publisher's checksum, set `AIDC_GODOT_SHA512_WIN` or
`AIDC_GODOT_SHA512_LINUX` to the line for that file in the Godot release's `SHA512-SUMS.txt`
(`AIDC_GODOT_SHA256_…` takes a SHA-256 instead). The build then fails on a mismatch and records
`"integrity": "sha512"` in the manifest; without a checksum the manifest says `"unverified"`.
It omits development `.godot` and Python caches. The binary is an explicit local build input and is
not committed to this repository. Without a bundled binary, configure `AIDC_GODOT_BIN` on the
target computer. Bundling Godot is supported on Windows and Linux.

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

## Windows — server installer

Run `aidc-studio-<version>-server-win64-setup.exe` to install **AIDC Studio Server**.

- installs to `C:\Program Files\AIDC Studio` (a per-user install without administrator rights is offered too),
- adds **AIDC Studio Server** to the Start menu and optionally to the desktop,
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

## Linux — server install.sh

```sh
tar xzf aidc-studio-<version>-server-linux64.tar.gz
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
sh start.sh --host 192.168.1.10           # replace with the server's interface address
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
desktop edition → `data/projects` in Electron’s user-data folder.

## InferenceX benchmark data

Open **Measurement & calibration** in the workload simulation and select **Import InferenceX data**.
The data is saved in the active project folder and used by every project on that server.
From an extracted server archive, you can also run `npm run benchmarks:inferencex`.
For a custom project folder, run `npm run benchmarks:inferencex -- /path/to/projects`.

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

Apache-2.0 (see `LICENSE`, `NOTICE`, `TRADEMARKS.md`). The web build ships `LICENSE.txt`, `NOTICE.txt` and
`THIRD_PARTY_NOTICES.txt` at its root and exposes all three under **Settings → About**. See `THIRD_PARTY_NOTICES.md`
for notices covering the full package.

## Building release targets

`npm run release` builds the server and desktop editions for Windows x64 and Linux x64.
Choose `--platform win|linux|mac|all` and `--edition server|desktop|all` to narrow the targets.
Windows portable ZIPs can be built on Linux; Windows setup executables require Inno Setup 6 on a Windows host.
Use `--require-installers` for release jobs so a missing compiler fails the build. `AIDC_ISCC` can point to the compiler.
Build the macOS packages on a Mac. The desktop build defaults to the Node.js architecture on the build
host; `--arch x64` or `--arch arm64` selects either Electron runtime. A Mac can package both, but desktop
execution checks must use a compatible Mac.
`ELECTRON_CACHE` selects the Electron download cache.

```sh
npm run release -- --platform win
npm run release -- --platform win --require-installers  # on Windows
npm run release -- --platform linux
npm run release -- --platform mac --arch x64             # on macOS
npm run release -- --platform mac --edition desktop --arch arm64 --skip-build
node tools/release/smoke-release.mjs                     # after building both editions for the host OS
```

Attach only installers and runnable desktop and server archives to GitHub releases.
Publish recordings in [AIDC-Studio-Media](https://github.com/haanjack/AIDC-Studio-Media/tree/main/videos).
Check playback at `https://haanjack.github.io/AIDC-Studio-Media/videos/<filename>.mp4`
before updating the READMEs and user guides. Keep preview images in `docs/media/` here.

The **Windows release** workflow runs manually or on `v*` tags. A manual run without
`release_tag` uploads the server ZIP, desktop portable ZIP, both setup executables, and checksums
as a workflow artifact. Tag runs, or manual runs with an existing `release_tag`, attach the four
packages directly to that GitHub release, avoiding Actions artifact
storage quotas. Create the release draft before the attachment step. The workflow verifies that
the checkout matches the source tag; it does not publish the draft.

The workflow checks both packaged server runtimes and silently installs both setup files into separate
temporary folders. The server setup check verifies the installed product name and the Start menu shortcut.

The **macOS release** workflow uses an Intel Mac to build both desktop ZIPs and the shared server
archive. It launches the Intel desktop and server and checks both ZIPs, versions, architectures and
code signatures. It cannot test a native Apple silicon launch. Run it manually with an existing
`release_tag` to retry a draft release. The workflow verifies checksums locally and attaches all three packages.

Legacy `--only win` / `--only linux` still select just the server edition; `--only desktop` selects both desktop targets.
