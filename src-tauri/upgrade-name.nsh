; Reuse the previous per-user installation on upgrades. The uninstall key in
; Tauri's stock NSIS template is based on productName, not the bundle ID.
!define PREVIOUS_NAME "手边 At Hand"
Var MigratingName
!macro NSIS_HOOK_PREINSTALL
  ReadRegStr $R0 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${PREVIOUS_NAME}" "InstallLocation"
  ${If} $R0 == '$\"$LOCALAPPDATA\${PREVIOUS_NAME}$\"'
  ${AndIf} $INSTDIR == "$LOCALAPPDATA\手边"
  ${AndIf} ${FileExists} "$LOCALAPPDATA\${PREVIOUS_NAME}\flashfind.exe"
  ${AndIfNot} ${FileExists} "$INSTDIR\flashfind.exe"
    StrCpy $R1 "$INSTDIR"
    StrCpy $INSTDIR "$LOCALAPPDATA\${PREVIOUS_NAME}"
    SetOutPath "$INSTDIR"
    RMDir "$R1"
    StrCpy $MigratingName 1
  ${EndIf}
!macroend

!macro MigrateShortcut DIR
  !insertmacro IsShortcutTarget "${DIR}\${PREVIOUS_NAME}.lnk" "$INSTDIR\flashfind.exe"
  Pop $R0
  ${If} $R0 = 1
    ${If} ${FileExists} "${DIR}\手边.lnk"
      !insertmacro IsShortcutTarget "${DIR}\手边.lnk" "$INSTDIR\flashfind.exe"
      Pop $R0
      ${If} $R0 = 1
        Delete "${DIR}\${PREVIOUS_NAME}.lnk"
      ${EndIf}
    ${Else}
      Rename "${DIR}\${PREVIOUS_NAME}.lnk" "${DIR}\手边.lnk"
    ${EndIf}
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ${If} $MigratingName = 1
    ReadRegStr $R0 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\手边" "InstallLocation"
    ${If} $R0 == '$\"$INSTDIR$\"'
      DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${PREVIOUS_NAME}"
      !insertmacro MigrateShortcut "$SMPROGRAMS"
      !insertmacro MigrateShortcut "$DESKTOP"
    ${EndIf}
  ${EndIf}
!macroend
