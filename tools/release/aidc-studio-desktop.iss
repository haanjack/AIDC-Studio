; AIDC Studio DESKTOP — Windows installer for the Electron edition (compiled by tools/release/build-release.mjs).
; Fully standalone: the Electron runtime with its bundled Node 24 ships inside, no external Node.js needed.
; Data lives in %APPDATA%\aidc-studio (per user), preserved on uninstall.

#define AppName "AIDC Studio"
#ifndef AppVersion
#define AppVersion "0.1.10"
#endif
#ifndef StageDir
#define StageDir "..\\..\\.release\\electron-out\\aidc-studio-win32-x64"
#endif
#ifndef OutDir
#define OutDir "..\\..\\dist-release"
#endif
#ifndef AppExe
#define AppExe "aidc-studio.exe"
#endif

[Setup]
AppId={{5F2D8E1B-9A4C-4E6F-8D2A-1C3B5A7E9D41}
AppName={#AppName} (Desktop)
AppVersion={#AppVersion}
AppPublisher=AIDC Studio contributors
DefaultDirName={autopf}\{#AppName} Desktop
DefaultGroupName={#AppName} Desktop
DisableProgramGroupPage=yes
LicenseFile={#StageDir}\LICENSE
OutputDir={#OutDir}
OutputBaseFilename=aidc-studio-{#AppVersion}-desktop-win64-setup
SetupIconFile={#StageDir}\aidc-studio.ico
UninstallDisplayIcon={app}\{#AppExe}
UninstallDisplayName={#AppName} (Desktop)
WizardStyle=modern
Compression=lzma2/max
SolidCompression=yes
ArchitecturesInstallIn64BitMode=x64compatible
PrivilegesRequiredOverridesAllowed=dialog commandline

[Tasks]
Name: "desktopicon"; Description: "Create a &desktop icon"; GroupDescription: "Additional icons:"

[Files]
Source: "{#StageDir}\*"; DestDir: "{app}"; Flags: recursesubdirs ignoreversion

[Icons]
Name: "{autoprograms}\{#AppName} Desktop"; Filename: "{app}\{#AppExe}"; WorkingDir: "{app}"; IconFilename: "{app}\aidc-studio.ico"
Name: "{autodesktop}\{#AppName} Desktop"; Filename: "{app}\{#AppExe}"; WorkingDir: "{app}"; IconFilename: "{app}\aidc-studio.ico"; Tasks: desktopicon

[Run]
Filename: "{app}\{#AppExe}"; Description: "Launch {#AppName}"; Flags: postinstall nowait skipifsilent runasoriginaluser

[UninstallDelete]
; per-user data in %APPDATA%\aidc-studio (projects, versions, locks, server.log) is intentionally PRESERVED
