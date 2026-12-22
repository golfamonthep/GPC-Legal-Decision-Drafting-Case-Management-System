; Inno Setup 6 Script — GPC Legal Decision Drafter (All-in-One 1-Click Offline Installer)
; Bundles: Node.js 22 LTS + Python 3.11 + OCR wheels + OpenThai 2.2.1 + Pre-built Next.js App

#ifndef AppVersion
  #define AppVersion "1.3.0"
#endif
#ifndef StagingDir
  #define StagingDir "staging"
#endif
#ifndef OutputDir
  #define OutputDir "dist"
#endif

[Setup]
AppId={{E8A7C9B4-4F12-4A9E-9D6B-7B1120GPC001}
AppName=ระบบจัดทำฉบับร่างคำวินิจฉัย ก.พ.ค.ตร.
AppVerName=ระบบจัดทำฉบับร่างคำวินิจฉัย ก.พ.ค.ตร. (v{#AppVersion})
AppVersion={#AppVersion}
AppPublisher=สำนักงาน ก.พ.ค.ตร. (พล.ต.อ.วิเชียร พจน์โพธิ์ศรี)
AppPublisherURL=https://gpc-drafter-web.vercel.app
DefaultDirName={localappdata}\GPC-Drafter
DefaultGroupName=ระบบจัดทำฉบับร่างคำวินิจฉัย ก.พ.ค.ตร.
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
DisableWelcomePage=yes
DisableDirPage=yes
DisableProgramGroupPage=yes
DisableReadyPage=yes
WizardStyle=modern
SetupIconFile={#StagingDir}\kpkt-icon.ico
UninstallDisplayIcon={app}\kpkt-icon.ico
OutputDir={#OutputDir}
OutputBaseFilename=GPC-Drafter-Setup-v{#AppVersion}
Compression=lzma2/normal
SolidCompression=yes
CloseApplications=yes
RestartApplications=no

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Messages]
ButtonNext=ติดตั้ง >
ButtonInstall=ติดตั้งทันที
ButtonFinish=เสร็จสิ้น
WizardInstalling=กำลังติดตั้งโปรแกรม + Node.js + Python + โมเดล OpenThai 2.2.1...
InstallingLabel=กรุณารอสักครู่ ระบบกำลังเตรียมไฟล์ทั้งหมดลงเครื่องให้พร้อมใช้งานออฟไลน์

[Files]
; Bundle entire self-contained runtime + OpenThai 2.2.1 + pre-built Next.js standalone app
; NOTE: app\data\drafter-store.json and officer-config.json are NEVER overwritten on upgrade!
Source: "{#StagingDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Dirs]
Name: "{app}\app\data"
Name: "{app}\app\data\logs"

[Icons]
Name: "{autodesktop}\จัดทำฉบับร่างคำวินิจฉัย ก.พ.ค.ตร."; Filename: "wscript.exe"; Parameters: """{app}\gpc-launcher.vbs"""; WorkingDir: "{app}"; IconFilename: "{app}\kpkt-icon.ico"; Comment: "เปิดโปรแกรมจัดทำฉบับร่างคำวินิจฉัย ก.พ.ค.ตร. (OpenThai 2.2.1 ออฟไลน์ + ซิงค์อัตโนมัติ)"
Name: "{group}\จัดทำฉบับร่างคำวินิจฉัย ก.พ.ค.ตร."; Filename: "wscript.exe"; Parameters: """{app}\gpc-launcher.vbs"""; WorkingDir: "{app}"; IconFilename: "{app}\kpkt-icon.ico"
Name: "{group}\ปิดโปรแกรม ก.พ.ค.ตร."; Filename: "powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File ""{app}\stop-gpc.ps1"""; WorkingDir: "{app}"; IconFilename: "{app}\kpkt-icon.ico"
Name: "{group}\ถอนการติดตั้ง"; Filename: "{uninstallexe}"

[Run]
Filename: "wscript.exe"; Parameters: """{app}\gpc-launcher.vbs"""; WorkingDir: "{app}"; Description: "เปิดโปรแกรมจัดทำฉบับร่างคำวินิจฉัย ก.พ.ค.ตร. ทันที"; Flags: nowait postinstall skipifsilent

[UninstallRun]
Filename: "powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File ""{app}\stop-gpc.ps1"""; Flags: runhidden; RunOnceId: "StopGpcBeforeUninstall"

[Code]
var
  OfficerPage: TInputQueryWizardPage;

procedure InitializeWizard;
begin
  OfficerPage := CreateInputQueryPage(
    wpWelcome,
    'ติดตั้งระบบจัดทำฉบับร่างคำวินิจฉัย ก.พ.ค.ตร.',
    'ติดตั้งครบในคลิกเดียว (รวม Node.js + Python + โมเดล OpenThai 2.2.1 + ซิงค์ขึ้นเว็บอัตโนมัติ)',
    'กรุณาระบุชื่อนิติกรสำหรับแสดงชื่อผู้ส่งงานบนเว็บท่านกรรมการ (หรือกด "ติดตั้ง >" ได้ทันทีโดยไม่ต้องตั้งค่าเพิ่ม):'
  );
  OfficerPage.Add('ชื่อ–ตำแหน่งนิติกร:', False);
  OfficerPage.Values[0] := ExpandConstant('{username}');
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  StopScript: String;
  ResultCode: Integer;
begin
  Result := '';
  StopScript := ExpandConstant('{app}\stop-gpc.ps1');
  if FileExists(StopScript) then
  begin
    Exec(
      'powershell.exe',
      '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + StopScript + '"',
      '',
      SW_HIDE,
      ewWaitUntilTerminated,
      ResultCode
    );
  end;
end;

function JsonEscape(const S: String): String;
var
  R: String;
begin
  R := S;
  StringChangeEx(R, '\', '\\', True);
  StringChangeEx(R, '"', '\"', True);
  StringChangeEx(R, #13, '', True);
  StringChangeEx(R, #10, '', True);
  Result := R;
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  CfgPath: String;
  OfficerName: String;
  JsonBody: String;
begin
  if CurStep = ssPostInstall then
  begin
    CfgPath := ExpandConstant('{app}\app\data\officer-config.json');
    if not FileExists(CfgPath) then
    begin
      OfficerName := Trim(OfficerPage.Values[0]);
      if OfficerName = '' then
        OfficerName := 'นิติกร ก.พ.ค.ตร.';
      JsonBody :=
        '{' + #13#10 +
        '  "officerName": "' + JsonEscape(OfficerName) + '",' + #13#10 +
        '  "portalUrl": "https://gpc-drafter-web.vercel.app",' + #13#10 +
        '  "syncToken": "",' + #13#10 +
        '  "autoSyncOnDraft": true' + #13#10 +
        '}' + #13#10;
      SaveStringToFile(CfgPath, Utf8Encode(JsonBody), False);
    end;
  end;
end;
