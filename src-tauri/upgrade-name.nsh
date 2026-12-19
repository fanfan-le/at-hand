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
    ClearErrors
    FileOpen $R1 "$DESKTOP\${NAME}.lnk" r
    ${IfNot} ${Errors}
      FileSeek $R1 0 END $R2
      FileSeek $R1 0 SET
      ${If} $R2 == $R3
      ${AndIf} $R3 > 0
        FileSeek $R4 0 SET
        ${DoWhile} $R2 > 0
          FileReadByte $R1 $R5
          FileReadByte $R4 $R6
          ${If} ${Errors}
          ${OrIf} $R5 != $R6
            ${Break}
          ${EndIf}
          IntOp $R2 $R2 - 1
        ${Loop}
        FileClose $R1
        ${If} $R2 == 0
          System::Call 'kernel32::CopyFileW(w "$PLUGINSDIR\ready.lnk", w "$DESKTOP\${NAME}.lnk", i 0) i.r1'
        ${EndIf}
      ${Else}
        FileClose $R1
      ${EndIf}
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
      ClearErrors
      FileOpen $R4 "$PLUGINSDIR\empty.lnk" r
      ${If} ${Errors}
        Return
      ${EndIf}
      FileSeek $R4 0 END $R3
      Sleep 350
      !insertmacro RepairSharedLink "手边"
      ${If} $MigratingName = 1
        !insertmacro RepairSharedLink "${PREVIOUS_NAME}"
      ${EndIf}
      FileClose $R4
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
