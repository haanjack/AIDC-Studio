; AIDC Studio Server — Windows installer (Inno Setup). Compiled by tools/release/build-release.mjs:
;   ISCC /DAppVersion=<ver> /DStageDir=<staging> /DOutDir=<dist-release> aidc-studio.iss
; Requires Node.js 24 on the target machine (checked in InitializeSetup); the app runs from
; {app}\start.bat, which keeps the server console open as the log window.

#define AppName "AIDC Studio Server"
#ifndef AppVersion
#define AppVersion "0.1.10"
#endif
#ifndef StageDir
#define StageDir "..\\..\\.release\\aidc-studio"
#endif
#ifndef OutDir
#define OutDir "..\\..\\dist-release"
#endif

[Setup]
AppId={{8A5C1D9E-4B7F-4C2A-9E3D-6F1B2C4D5E6F}
AppName={#AppName}
AppVersion={#AppVersion}
AppPublisher=AIDC Studio contributors
DefaultDirName={autopf}\AIDC Studio
DefaultGroupName={#AppName}
DisableProgramGroupPage=yes
LicenseFile={#StageDir}\LICENSE
OutputDir={#OutDir}
OutputBaseFilename=aidc-studio-{#AppVersion}-server-win64-setup
VersionInfoDescription={#AppName} Setup
VersionInfoProductName={#AppName}
SetupIconFile={#StageDir}\aidc-studio.ico
UninstallDisplayIcon={app}\aidc-studio.ico
UninstallDisplayName={#AppName}
WizardStyle=modern
Compression=lzma2/max
SolidCompression=yes
ArchitecturesInstallIn64BitMode=x64compatible
; allow per-user installs without admin (setup asks, or pass /CURRENTUSER /ALLUSERS on the command line)
PrivilegesRequiredOverridesAllowed=dialog commandline

[Tasks]
Name: "desktopicon"; Description: "Create a &desktop icon"; GroupDescription: "Additional icons:"

[Files]
Source: "{#StageDir}\*"; DestDir: "{app}"; Flags: recursesubdirs ignoreversion

[Icons]
; the shortcut runs the launcher (server console + browser); the icon comes from the payload
Name: "{autoprograms}\{#AppName}"; Filename: "{app}\start.bat"; WorkingDir: "{app}"; IconFilename: "{app}\aidc-studio.ico"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\start.bat"; WorkingDir: "{app}"; IconFilename: "{app}\aidc-studio.ico"; Tasks: desktopicon

[Run]
Filename: "{app}\start.bat"; Description: "Launch {#AppName}"; Flags: postinstall nowait skipifsilent shellexec runasoriginaluser

[UninstallDelete]
; the app's live data (data\projects, versions, locks, trash, catalog) is intentionally PRESERVED on uninstall

[Code]
procedure RetireLegacyShortcut(const Folder: String);
var
  OldShortcut, Target: String;
  Shell, Link: Variant;
begin
  OldShortcut := AddBackslash(Folder) + 'AIDC Studio.lnk';
  if not FileExists(OldShortcut) or not FileExists(AddBackslash(Folder) + '{#AppName}.lnk') then
    Exit;

  try
    Shell := CreateOleObject('WScript.Shell');
    Link := Shell.CreateShortcut(OldShortcut);
    Target := Link.TargetPath;
    if CompareText(Target, ExpandConstant('{app}\start.bat')) = 0 then
      DeleteFile(OldShortcut);
  except
    Log('Could not inspect the previous shortcut at ' + OldShortcut);
  end;
end;

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if CurStep = ssPostInstall then
  begin
    RetireLegacyShortcut(ExpandConstant('{autoprograms}'));
    RetireLegacyShortcut(ExpandConstant('{autodesktop}'));
  end;
end;

function NodeInstalled(): Boolean;
var
  installPath: String;
begin
  Result := RegQueryStringValue(HKLM, 'SOFTWARE\Node.js', 'InstallPath', installPath)
    or RegQueryStringValue(HKCU, 'SOFTWARE\Node.js', 'InstallPath', installPath)
    or RegQueryStringValue(HKLM, 'SOFTWARE\WOW6432Node\Node.js', 'InstallPath', installPath);
end;

function InitializeSetup(): Boolean;
begin
  Result := True;
  if not NodeInstalled() then
    Result := MsgBox(
      'Node.js 24 is required but does not appear to be installed.' + #13#10 + #13#10 +
      'Install it from https://nodejs.org and run this setup again.',
      mbConfirmation, MB_OKCANCEL) = IDOK;
  if not Result then
    MsgBox('Setup cancelled. Please install Node.js 24 first (https://nodejs.org).', mbInformation, MB_OK);
end;
