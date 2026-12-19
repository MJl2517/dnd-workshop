Unicode True
!include "MUI2.nsh"
!include "LogicLib.nsh"
!define APP "DnD Workshop Test"
!define BASE "$LOCALAPPDATA\Programs\DnD Workshop Test"
!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\DnDWorkshopTest"
Name "${APP} ${VERSION}"
OutFile "${OUTPUT}"
InstallDir "${BASE}"
RequestExecutionLevel user
SetCompressor zlib
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Russian"

Section
  SetOutPath "$INSTDIR"
  File /r "${SOURCE}\*"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  ${If} $INSTDIR == "${BASE}"
    CreateShortcut "$SMPROGRAMS\${APP}.lnk" "$INSTDIR\DnD Workshop.exe"
    WriteRegStr HKCU "${KEY}" "DisplayName" "${APP}"
    WriteRegStr HKCU "${KEY}" "DisplayVersion" "${VERSION}"
    WriteRegStr HKCU "${KEY}" "DisplayIcon" "$INSTDIR\DnD Workshop.exe"
    WriteRegStr HKCU "${KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  ${EndIf}
SectionEnd

Section "Uninstall"
  ${If} $INSTDIR == "${BASE}"
    Delete "$SMPROGRAMS\${APP}.lnk"
    DeleteRegKey HKCU "${KEY}"
  ${EndIf}
  !include "${MANIFEST}"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd
