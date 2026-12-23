; Inno Setup 6 Script — GPC Legal Decision Drafter (All-in-One Offline Installer + Selectable Dir + Per-Officer Access Key)
; Bundles: Node.js 22 LTS + Python 3.11 + OCR wheels + OpenThai 2.2.1 + Pre-built Next.js App + Encrypted Access Vault

#ifndef AppVersion
  #define AppVersion "2.0.1"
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
DisableDirPage=no
DirExistsWarning=no
UsePreviousAppDir=yes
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
ButtonBack=< ย้อนกลับ
ButtonNext=ถัดไป >
ButtonInstall=ติดตั้งทันที
ButtonFinish=เสร็จสิ้น
ButtonCancel=ยกเลิก
ButtonBrowse=เลือกโฟลเดอร์...
WizardSelectDir=เลือกโฟลเดอร์สำหรับติดตั้งโปรแกรม
SelectDirDesc=คุณต้องการติดตั้งระบบจัดทำฉบับร่างคำวินิจฉัย ก.พ.ค.ตร. ไว้ที่ใด?
SelectDirLabel3=ระบบจะติดตั้งโปรแกรม (รวม Node.js + Python + โมเดล OpenThai 2.2.1) ลงในโฟลเดอร์ด้านล่าง
SelectDirBrowseLabel=กด "ถัดไป >" เพื่อใช้โฟลเดอร์นี้ หรือกด "เลือกโฟลเดอร์..." เพื่อเลือกไดรฟ์/โฟลเดอร์อื่น (เช่น D:\GPC-Drafter)
DiskSpaceGBLabel=ต้องการพื้นที่ว่างอย่างน้อย [gb] GB
DiskSpaceMBLabel=ต้องการพื้นที่ว่างอย่างน้อย [mb] MB
WizardInstalling=กำลังติดตั้งโปรแกรม + Node.js + Python + โมเดล OpenThai 2.2.1...
InstallingLabel=กรุณารอสักครู่ ระบบกำลังเตรียมไฟล์ทั้งหมดลงเครื่องให้พร้อมใช้งานออฟไลน์

[Files]
; Lightweight temp-only files for pre-install offline Access Key gate (extracted ONLY to {tmp})
Source: "{#StagingDir}\verify-access-key.ps1"; Flags: dontcopy
Source: "{#StagingDir}\app\access-vault.json"; Flags: dontcopy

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
  AlreadyActivated: Boolean;
  ExistingKeyId: String;
  ValidatedAccessKey: String;
  UserEditedOfficerName: Boolean;

function ExtractJsonFieldValue(const JsonStr, FieldName: String): String;
var
  KeyToken, Rest: String;
  P, EndQ: Integer;
begin
  Result := '';
  KeyToken := '"' + FieldName + '"';
  P := Pos(KeyToken, JsonStr);
  if P = 0 then Exit;
  Rest := Copy(JsonStr, P + Length(KeyToken), MaxInt);
  P := Pos(':', Rest);
  if P = 0 then Exit;
  Rest := Trim(Copy(Rest, P + 1, MaxInt));
  if (Length(Rest) < 2) or (Rest[1] <> '"') then Exit;
  Rest := Copy(Rest, 2, MaxInt);
  EndQ := Pos('"', Rest);
  if EndQ > 1 then
    Result := Copy(Rest, 1, EndQ - 1);
end;

function DetectExistingActivation(const BaseDir: String; var OutKeyId: String; var OutName: String): Boolean;
var
  CfgPath: String;
  RawBytes: AnsiString;
  JsonText, SyncTok: String;
begin
  Result := False;
  OutKeyId := '';
  OutName := '';
  if Trim(BaseDir) = '' then Exit;
  CfgPath := AddBackslash(BaseDir) + 'app\data\officer-config.json';
  if not FileExists(CfgPath) then Exit;
  if not LoadStringFromFile(CfgPath, RawBytes) then Exit;
  JsonText := UTF8Decode(RawBytes);
  OutKeyId := Trim(ExtractJsonFieldValue(JsonText, 'accessKeyId'));
  OutName := Trim(ExtractJsonFieldValue(JsonText, 'officerName'));
  SyncTok := Trim(ExtractJsonFieldValue(JsonText, 'syncToken'));
  if (Pos('GPC-', Uppercase(OutKeyId)) = 1) and (Pos('v2.' + Uppercase(OutKeyId) + '.', SyncTok) = 1) then
    Result := True;
end;

function CanWriteToTargetDir(const TargetDir: String): Boolean;
var
  ProbeDir, ParentDir, TestFile: String;
begin
  Result := False;
  ProbeDir := RemoveBackslashUnlessRoot(Trim(TargetDir));
  if ProbeDir = '' then Exit;
  while (ProbeDir <> '') and (not DirExists(ProbeDir)) do
  begin
    ParentDir := RemoveBackslashUnlessRoot(ExtractFileDir(ProbeDir));
    if ParentDir = ProbeDir then Break;
    ProbeDir := ParentDir;
  end;
  if not DirExists(ProbeDir) then Exit;
  TestFile := AddBackslash(ProbeDir) + '.gpc_write_check.tmp';
  if SaveStringToFile(TestFile, 'ok', False) then
  begin
    DeleteFile(TestFile);
    Result := True;
  end;
end;

function SanitizeAccessKey(const Raw: String): String;
var
  I: Integer;
  Ch: Char;
begin
  Result := '';
  for I := 1 to Length(Raw) do
  begin
    Ch := Raw[I];
    if (Ch <> ' ') and (Ch <> #9) and (Ch <> #13) and (Ch <> #10) then
      Result := Result + Uppercase(Ch);
  end;
end;

function IsSafeKeyChars(const S: String): Boolean;
var
  I: Integer;
  Ch: Char;
begin
  Result := (Length(S) >= 8) and (Length(S) <= 64);
  if not Result then Exit;
  for I := 1 to Length(S) do
  begin
    Ch := S[I];
    if not (((Ch >= 'A') and (Ch <= 'Z')) or ((Ch >= '0') and (Ch <= '9')) or (Ch = '-')) then
    begin
      Result := False;
      Exit;
    end;
  end;
end;

function VerifyAccessKeyOffline(const CleanKey: String): Boolean;
var
  VerifyScript, VaultFile, CmdArgs: String;
  ResultCode: Integer;
begin
  Result := False;
  if not IsSafeKeyChars(CleanKey) then Exit;
  VerifyScript := ExpandConstant('{tmp}\verify-access-key.ps1');
  VaultFile := ExpandConstant('{tmp}\access-vault.json');
  if not FileExists(VerifyScript) then
    ExtractTemporaryFile('verify-access-key.ps1');
  if not FileExists(VaultFile) then
    ExtractTemporaryFile('access-vault.json');
  CmdArgs :=
    '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + VerifyScript +
    '" -Mode Verify -VaultPath "' + VaultFile + '" -AccessKey "' + CleanKey + '"';
  if Exec('powershell.exe', CmdArgs, '', SW_HIDE, ewWaitUntilTerminated, ResultCode) and (ResultCode = 0) then
    Result := True;
end;

procedure RefreshOfficerPageForDir(const TargetDir: String);
var
  SavedName, ParamName: String;
begin
  AlreadyActivated := DetectExistingActivation(TargetDir, ExistingKeyId, SavedName);
  ParamName := Trim(ExpandConstant('{param:OFFICERNAME|}'));

  if AlreadyActivated then
  begin
    OfficerPage.SubCaptionLabel.Caption :=
      'ตรวจพบสิทธิ์การใช้งานเดิมในโฟลเดอร์นี้แล้ว (' + ExistingKeyId + ')' + #13#10 +
      'กด "ติดตั้งทันที" เพื่ออัปเดตเวอร์ชันทับได้ทันทีโดยไม่ต้องกรอกรหัส Access Key ซ้ำ (ข้อมูลสำนวนเดิมอยู่ครบ):';
    OfficerPage.PromptLabels[1].Caption :=
      'รหัส Access Key (เว้นว่างไว้เพื่อใช้สิทธิ์เดิม ' + ExistingKeyId + ' หรือกรอกรหัสใหม่เพื่อเปลี่ยน):';
  end
  else
  begin
    OfficerPage.SubCaptionLabel.Caption :=
      'กรุณากรอกชื่อ–ตำแหน่งนิติกร และรหัส Access Key ประจำตัวที่ได้รับจากสำนักงาน ก.พ.ค.ตร.' + #13#10 +
      '(กรอกเพียงครั้งเดียวตอนติดตั้งครั้งแรก — ใช้งานออฟไลน์ได้ 100% ไม่ต้อง Login ซ้ำทุกวัน):';
    OfficerPage.PromptLabels[1].Caption :=
      'รหัส Access Key ประจำตัว (เช่น GPC-01-XXXX-XXXX):';
  end;

  if (not UserEditedOfficerName) then
  begin
    if ParamName <> '' then
      OfficerPage.Values[0] := ParamName
    else if SavedName <> '' then
      OfficerPage.Values[0] := SavedName
    else if Trim(OfficerPage.Values[0]) = '' then
      OfficerPage.Values[0] := ExpandConstant('{username}');
  end;
end;

procedure InitializeWizard;
var
  ParamName, ParamKey: String;
begin
  ValidatedAccessKey := '';
  AlreadyActivated := False;
  ExistingKeyId := '';
  UserEditedOfficerName := False;
  ParamName := Trim(ExpandConstant('{param:OFFICERNAME|}'));
  ParamKey := SanitizeAccessKey(ExpandConstant('{param:ACCESSKEY|}'));

  // Place Officer & Access Key page AFTER directory selection so existing activation is checked on the exact chosen directory!
  OfficerPage := CreateInputQueryPage(
    wpSelectDir,
    'ลงทะเบียนสิทธิ์การใช้งาน ก.พ.ค.ตร.',
    'กรอกชื่อนิติกรและรหัส Access Key ประจำตัว (เฉพาะการติดตั้งครั้งแรกในโฟลเดอร์นี้)',
    'กรุณากรอกชื่อ–ตำแหน่งนิติกร และรหัส Access Key ประจำตัวที่ได้รับจากสำนักงาน ก.พ.ค.ตร.'
  );
  OfficerPage.Add('ชื่อ–ตำแหน่งนิติกร:', False);
  OfficerPage.Add('รหัส Access Key ประจำตัว (เช่น GPC-01-XXXX-XXXX):', False);

  if ParamName <> '' then
    OfficerPage.Values[0] := ParamName
  else
    OfficerPage.Values[0] := ExpandConstant('{username}');
  OfficerPage.Values[1] := ParamKey;
end;

procedure CurPageChanged(CurPageID: Integer);
begin
  if CurPageID = wpSelectDir then
  begin
    WizardForm.NextButton.Caption := 'ถัดไป >';
  end
  else if CurPageID = OfficerPage.ID then
  begin
    RefreshOfficerPageForDir(WizardDirValue);
    WizardForm.NextButton.Caption := 'ติดตั้งทันที';
  end;
end;

function NextButtonClick(CurPageID: Integer): Boolean;
var
  CleanKey, SavedName: String;
begin
  Result := True;

  if CurPageID = wpSelectDir then
  begin
    if not CanWriteToTargetDir(WizardDirValue) then
    begin
      MsgBox(
        'ไม่สามารถเขียนไฟล์ลงในโฟลเดอร์นี้ได้ (อาจเป็นโฟลเดอร์ระบบที่ต้องใช้สิทธิ์ผู้ดูแลเครื่อง)' + #13#10 +
        'กรุณาเลือกโฟลเดอร์อื่นที่บันทึกไฟล์ได้ เช่น D:\GPC-Drafter หรือ ' + ExpandConstant('{localappdata}\GPC-Drafter'),
        mbError,
        MB_OK
      );
      Result := False;
      Exit;
    end;
    Result := True;
    Exit;
  end;

  if CurPageID = OfficerPage.ID then
  begin
    // Re-check activation against the exact selected directory (works for both interactive & /DIR= upgrades)
    AlreadyActivated := DetectExistingActivation(WizardDirValue, ExistingKeyId, SavedName);
    if Trim(OfficerPage.Values[0]) <> ExpandConstant('{username}') then
      UserEditedOfficerName := True;

    CleanKey := SanitizeAccessKey(OfficerPage.Values[1]);
    if CleanKey = '' then
    begin
      if AlreadyActivated then
      begin
        ValidatedAccessKey := '';
        Result := True;
        Exit;
      end;
      MsgBox(
        'กรุณากรอกรหัส Access Key ประจำตัวที่ได้รับจากสำนักงาน ก.พ.ค.ตร.' + #13#10 +
        'ตัวอย่างรูปแบบ: GPC-01-XXXX-XXXX',
        mbError,
        MB_OK
      );
      Result := False;
      Exit;
    end;

    if not IsSafeKeyChars(CleanKey) then
    begin
      MsgBox(
        'รูปแบบรหัส Access Key ไม่ถูกต้อง (อนุญาตเฉพาะตัวอักษรอังกฤษ ตัวเลข และขีดคั่น -)' + #13#10 +
        'ตัวอย่างรูปแบบ: GPC-01-XXXX-XXXX',
        mbError,
        MB_OK
      );
      Result := False;
      Exit;
    end;

    if not VerifyAccessKeyOffline(CleanKey) then
    begin
      MsgBox(
        'รหัส Access Key ไม่ถูกต้อง ไม่สามารถดำเนินการติดตั้งได้' + #13#10 +
        'กรุณาตรวจสอบตัวอักษรและขีดคั่นให้ตรงตามตารางรหัสที่ได้รับจากสำนักงาน ก.พ.ค.ตร.',
        mbError,
        MB_OK
      );
      Result := False;
      Exit;
    end;

    ValidatedAccessKey := CleanKey;
    Result := True;
  end;
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  StopScript, ParamKey, SavedName: String;
  ResultCode: Integer;
begin
  Result := '';

  // Re-check target {app} directory (supports custom /DIR=... installs & prevents /VERYSILENT bypass!)
  AlreadyActivated := DetectExistingActivation(ExpandConstant('{app}'), ExistingKeyId, SavedName);
  if ValidatedAccessKey = '' then
  begin
    ParamKey := SanitizeAccessKey(ExpandConstant('{param:ACCESSKEY|}'));
    if ParamKey <> '' then
    begin
      if not VerifyAccessKeyOffline(ParamKey) then
      begin
        Result := 'รหัส Access Key ไม่ถูกต้อง ไม่สามารถติดตั้งโปรแกรมได้';
        Exit;
      end;
      ValidatedAccessKey := ParamKey;
    end
    else if not AlreadyActivated then
    begin
      Result := 'ต้องกรอกรหัส Access Key ประจำตัวที่ถูกต้องก่อนติดตั้งโปรแกรม (เช่น GPC-01-XXXX-XXXX)';
      Exit;
    end;
  end;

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

procedure CurStepChanged(CurStep: TSetupStep);
var
  CfgPath, NameTmpFile, VerifyScript, VaultFile, CmdArgs, OfficerName: String;
  ResultCode: Integer;
begin
  if CurStep = ssPostInstall then
  begin
    CfgPath := ExpandConstant('{app}\app\data\officer-config.json');
    if ValidatedAccessKey <> '' then
    begin
      OfficerName := Trim(OfficerPage.Values[0]);
      if OfficerName = '' then
        OfficerName := Trim(ExpandConstant('{param:OFFICERNAME|}'));
      if OfficerName = '' then
        OfficerName := 'นิติกร ก.พ.ค.ตร.';
      NameTmpFile := ExpandConstant('{tmp}\gpc-officer-name.txt');
      SaveStringToFile(NameTmpFile, Utf8Encode(OfficerName), False);

      VerifyScript := ExpandConstant('{app}\verify-access-key.ps1');
      VaultFile := ExpandConstant('{app}\app\access-vault.json');
      CmdArgs :=
        '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + VerifyScript +
        '" -Mode Activate -VaultPath "' + VaultFile +
        '" -AccessKey "' + ValidatedAccessKey +
        '" -OfficerNameFile "' + NameTmpFile +
        '" -ConfigOutPath "' + CfgPath + '"';
      Exec('powershell.exe', CmdArgs, '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
      DeleteFile(NameTmpFile);
    end;
  end;
end;
