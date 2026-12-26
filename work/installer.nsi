Unicode true
RequestExecutionLevel user
Name "余烬台球"
VIProductVersion "1.3.0.0"
VIAddVersionKey "ProductName" "余烬台球"
VIAddVersionKey "FileDescription" "余烬台球 安装程序"
VIAddVersionKey "FileVersion" "1.3.0"
VIAddVersionKey "ProductVersion" "1.3.0"
VIAddVersionKey "LegalCopyright" "Ember Pool 2026"
OutFile "..\release\余烬台球安装包.exe"
InstallDir "$LOCALAPPDATA\Programs\EmberPool"
SetCompressor /SOLID zlib
!include "MUI2.nsh"
!define MUI_ICON "..\app\assets\pool.ico"
!define MUI_UNICON "..\app\assets\pool.ico"
!define MUI_ABORTWARNING
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\余烬台球.exe"
!define MUI_FINISHPAGE_RUN_TEXT "启动余烬台球"
!define MUI_FINISHPAGE_SHOWREADME ""
!define MUI_FINISHPAGE_SHOWREADME_TEXT "创建桌面快捷方式"
!define MUI_FINISHPAGE_SHOWREADME_FUNCTION desktop
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"
Function desktop
CreateShortCut "$DESKTOP\余烬台球.lnk" "$INSTDIR\余烬台球.exe"
FunctionEnd
Section
IfFileExists "$INSTDIR\*.*" 0 fresh
IfFileExists "$INSTDIR\卸载余烬台球.exe" fresh 0
MessageBox MB_OK|MB_ICONEXCLAMATION "请使用空文件夹安装，以保留原有文件。" /SD IDOK
Abort
fresh:
SetOutPath "$INSTDIR"
File /r "..\release\余烬台球\*.*"
Delete "$INSTDIR\LICENSE.three-mesh-bvh.txt"
WriteUninstaller "$INSTDIR\卸载余烬台球.exe"
IfSilent finish
WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\EmberPool" "DisplayName" "余烬台球"
WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\EmberPool" "DisplayVersion" "1.3.0"
WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\EmberPool" "DisplayIcon" "$INSTDIR\余烬台球.exe"
WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\EmberPool" "UninstallString" '"$INSTDIR\卸载余烬台球.exe"'
finish:
SectionEnd
Section "Uninstall"
!include "unfiles.nsh"
ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\EmberPool" "DisplayIcon"
StrCmp $0 "$INSTDIR\余烬台球.exe" 0 done
DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\EmberPool"
Delete "$DESKTOP\余烬台球.lnk"
done:
Delete "$INSTDIR\卸载余烬台球.exe"
RMDir "$INSTDIR\resources"
RMDir "$INSTDIR\locales"
RMDir "$INSTDIR"
SectionEnd
