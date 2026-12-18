; Per-user, offline installer. The library in $APPDATA\awe is never removed.
!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "x64.nsh"

Name "awe"
RequestExecutionLevel user
InstallDir "$LOCALAPPDATA\Programs\awe"
ShowInstDetails show
ShowUninstDetails show

!define AWE_REG_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\io.github.prayagsoni08.awe"
!define AWE_MARKER "awe-install.marker"

!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN "$INSTDIR\awe.exe"
!define MUI_FINISHPAGE_RUN_NOTCHECKED
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

Function .onInit
  SetShellVarContext current
  SetRegView 64
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP "awe requires 64-bit Windows." /SD IDOK
    Abort
  ${EndIf}
  ; Don't overwrite or uninstall an arbitrary directory.
  StrCmp "$INSTDIR" "$LOCALAPPDATA\Programs\awe" path_ok
    MessageBox MB_ICONSTOP "awe installs in your local Programs folder." /SD IDOK
    Abort
  path_ok:
  IfFileExists "$INSTDIR\*" 0 check_running
  IfFileExists "$INSTDIR\${AWE_MARKER}" check_running 0
    MessageBox MB_ICONSTOP "The awe program folder already exists and is not a managed awe installation. Move it elsewhere before installing." /SD IDOK
    Abort
  check_running:
  FindWindow $0 "Chrome_WidgetWin_1" "awe"
  ${If} $0 != 0
    MessageBox MB_ICONSTOP "Close the running awe application, then run setup again." /SD IDOK
    Abort
  ${EndIf}
FunctionEnd

Section "Install awe"
  InitPluginsDir
  SetOutPath "$PLUGINSDIR"
  SetCompress off
  File /oname=app.7z "${APP_64}"
  SetCompress auto
  CreateDirectory "$PLUGINSDIR\payload"
  SetOutPath "$PLUGINSDIR\payload"
  Nsis7z::Extract "$PLUGINSDIR\app.7z"
  IfFileExists "$PLUGINSDIR\payload\awe.exe" 0 install_failed
  IfFileExists "$PLUGINSDIR\payload\resources\app.asar" 0 install_failed
  IfFileExists "$PLUGINSDIR\payload\resources\browser-extension\manifest.json" 0 install_failed

  SetOutPath "$INSTDIR"
  ClearErrors
  ; Mark the dedicated folder before copying so a failed setup can be retried.
  FileOpen $0 "$INSTDIR\${AWE_MARKER}" w
  IfErrors install_failed
  FileWrite $0 "awe ${VERSION}$\r$\n"
  FileClose $0
  ClearErrors
  CopyFiles /SILENT "$PLUGINSDIR\payload\*" "$INSTDIR"
  IfErrors install_failed
  IfFileExists "$INSTDIR\awe.exe" 0 install_failed
  IfFileExists "$INSTDIR\resources\app.asar" 0 install_failed
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  IfErrors install_failed

  CreateShortCut "$DESKTOP\awe.lnk" "$INSTDIR\awe.exe"
  CreateShortCut "$SMPROGRAMS\awe.lnk" "$INSTDIR\awe.exe"
  WriteRegStr HKCU "${AWE_REG_KEY}" "DisplayName" "awe"
  WriteRegStr HKCU "${AWE_REG_KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${AWE_REG_KEY}" "Publisher" "Prayag Soni"
  WriteRegStr HKCU "${AWE_REG_KEY}" "DisplayIcon" "$INSTDIR\awe.exe"
  WriteRegStr HKCU "${AWE_REG_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${AWE_REG_KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${AWE_REG_KEY}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKCU "${AWE_REG_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${AWE_REG_KEY}" "NoRepair" 1
  Goto install_done

  install_failed:
  MessageBox MB_ICONSTOP "Installation did not complete. Close awe and check disk space before retrying. Your saved library has not been touched." /SD IDOK
  SetErrorLevel 1
  Quit

  install_done:
SectionEnd

Function un.onInit
  SetShellVarContext current
  SetRegView 64
  StrCmp "$INSTDIR" "$LOCALAPPDATA\Programs\awe" un_path_ok
    MessageBox MB_ICONSTOP "Invalid awe installation folder." /SD IDOK
    Abort
  un_path_ok:
  IfFileExists "$INSTDIR\${AWE_MARKER}" un_check_running 0
    MessageBox MB_ICONSTOP "Cannot verify the awe installation." /SD IDOK
    Abort
  un_check_running:
  FindWindow $0 "Chrome_WidgetWin_1" "awe"
  ${If} $0 != 0
    MessageBox MB_ICONSTOP "Close awe before uninstalling." /SD IDOK
    Abort
  ${EndIf}
FunctionEnd

Section "Uninstall"
  SetOutPath "$TEMP"
  ClearErrors
  RMDir /r "$INSTDIR"
  IfErrors uninstall_failed
  Delete "$DESKTOP\awe.lnk"
  Delete "$SMPROGRAMS\awe.lnk"
  DeleteRegKey HKCU "${AWE_REG_KEY}"
  Goto uninstall_done

  uninstall_failed:
  MessageBox MB_ICONSTOP "Some program files could not be removed. Close awe and try again. Your saved library has not been removed." /SD IDOK
  SetErrorLevel 1

  uninstall_done:
SectionEnd
