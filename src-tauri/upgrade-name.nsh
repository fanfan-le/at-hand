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

; Parallels converts shared Desktop .lnk files asynchronously. Saving the
; AppUserModelID immediately after CreateShortcut can leave a link containing
; only that ID. Repair only a byte-for-byte match for our own empty link.
!macro RepairSharedLink NAME
  ${If} ${FileExists} "$DESKTOP\${NAME}.lnk"
    nsExec::Exec '"$SYSDIR\fc.exe" /B "$PLUGINSDIR\empty.lnk" "$DESKTOP\${NAME}.lnk"'
    Pop $R1
    ${If} $R1 == 0
      System::Call 'kernel32::CopyFileW(w "$PLUGINSDIR\ready.lnk", w "$DESKTOP\${NAME}.lnk", i 0) i.r1'
    ${EndIf}
  ${EndIf}
!macroend

!macro NSIS_HOOK_PREFINISHPAGE
  !undef MUI_FINISHPAGE_SHOWREADME_FUNCTION
  !define MUI_FINISHPAGE_SHOWREADME_FUNCTION CreateHandDesktopShortcut
  Function CreateHandDesktopShortcut
    Call CreateOrUpdateDesktopShortcut
    Call RepairHandDesktop
  FunctionEnd

  Function RepairHandDesktop
    StrCpy $R0 "$DESKTOP" 6
    ${If} $R0 != "\\Mac\"
      Return
    ${EndIf}
    InitPluginsDir
    !insertmacro SetLnkAppUserModelId "$PLUGINSDIR\empty.lnk"
    CreateShortcut "$PLUGINSDIR\ready.lnk" "$INSTDIR\flashfind.exe"
    !insertmacro SetLnkAppUserModelId "$PLUGINSDIR\ready.lnk"
    !insertmacro IsShortcutTarget "$PLUGINSDIR\ready.lnk" "$INSTDIR\flashfind.exe"
    Pop $R0
    ${If} $R0 = 1
      Sleep 350
      !insertmacro RepairSharedLink "手边"
      ${If} $MigratingName = 1
        !insertmacro RepairSharedLink "${PREVIOUS_NAME}"
      ${EndIf}
      Sleep 350
    ${EndIf}
  FunctionEnd
!macroend

!macro NSIS_HOOK_POSTINSTALL
  Call RepairHandDesktop
  ${If} $MigratingName = 1
    ReadRegStr $R0 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\手边" "InstallLocation"
    ${If} $R0 == '$\"$INSTDIR$\"'
      DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${PREVIOUS_NAME}"
      !insertmacro MigrateShortcut "$SMPROGRAMS"
      !insertmacro MigrateShortcut "$DESKTOP"
    ${EndIf}
  ${EndIf}
!macroend
