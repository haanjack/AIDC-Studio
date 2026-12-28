# AIDC Studio — native release package

The desktop packages include Electron, Node.js, the local API and the built web app.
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

## macOS — desktop

Download the desktop ZIP for your Mac: `macos-arm64` for Apple silicon (M-series) or `macos-x64`
for Intel. Extract it and move **AIDC Studio.app** to Applications. Node.js is included. Projects and
the server log live under `~/Library/Application Support/AIDC Studio`.

The app is ad-hoc signed and has not been notarized by Apple. If macOS blocks the first launch,
see [Apple's instructions for opening an app from an unidentified developer](https://support.apple.com/en-us/102445).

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

## Share a project

Export project JSON from the documents panel. The recipient chooses **Create a copy from a file…** on the home screen. Changes to one copy stay local. Back up the project folder separately to preserve saved versions.

## InferenceX benchmark data

Open **Measurement & calibration** in the workload simulation and select **Import InferenceX data**.
The data is saved in the active project folder and used by every project in that folder.
In a source checkout, you can also run `npm run benchmarks:inferencex`.
For a custom project folder, run `npm run benchmarks:inferencex -- /path/to/projects`.

## What is inside

```
apps/web/dist/     prebuilt web app (served at /, models under /assets/)
apps/server/src/   precompiled server (plain ESM JavaScript, .ts file names kept for path resolution)
engines/           Godot / Unreal export templates
node_modules/      @aidc/server production dependencies (pure JavaScript)
```

Not included (development only): TypeScript sources, Vite/Vitest/tsx/esbuild, the Python asset pipeline
(`tools/asset-pipeline`) and the test suite — see the repository's README for the development setup.

## Licences

Apache 2.0-NC (source-available, see `LICENSE`, `NOTICE`, `TRADEMARKS.md`). The web build ships `LICENSE.txt`, `NOTICE.txt` and
`THIRD_PARTY_NOTICES.txt` at its root and exposes all three under **Settings → About**. See `THIRD_PARTY_NOTICES.md`
for notices covering the full package.

## Building release targets

`npm run release` builds the desktop packages for Windows x64 and Linux x64.
Choose `--platform win|linux|mac|all` to narrow the targets.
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
node tools/release/smoke-release.mjs                     # after building the desktop package for the host OS
```

Attach only installers and runnable desktop archives to GitHub releases.
Publish recordings in [AIDC-Studio-Media](https://github.com/haanjack/AIDC-Studio-Media/tree/main/videos).
Check playback at `https://haanjack.github.io/AIDC-Studio-Media/videos/<filename>.mp4`
before updating the READMEs and user guides. Keep preview images in `docs/media/` here.

The Windows workflow tests the embedded runtime and installs the desktop setup in a temporary directory. It produces the installer and portable ZIP. The Intel Mac workflow builds both desktop ZIPs, verifies their versions, architectures and signatures, and launches the Intel app. Test Apple silicon on compatible hardware.

Create the release draft before attaching packages. Workflows verify the source tag and leave publication to the maintainer.
