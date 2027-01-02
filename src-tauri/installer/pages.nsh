; The look of the installer and the uninstaller: one plain window, light or dark as Windows is set.
; Tauri includes this file at the top of its script, so its pages can be replaced here.
; The texts of Tauri's page about an older version are not in the language files, because it never shows.

!include MUI2.nsh
!include LogicLib.nsh
!include nsDialogs.nsh
!include FileFunc.nsh
!include WinMessages.nsh

SetFont "Segoe UI" 10
ShowInstDetails nevershow
ShowUninstDetails nevershow
VIAddVersionKey "CompanyName" "Akoos"

!define WINDOW_WIDTH 540
!define WINDOW_HEIGHT 304
!define HEAD_LEFT 120

Var Dark
Var Dpi
Var Head
Var HeadLine
Var Page
Var Installed
Var OldFolder
Var FolderField
Var ShortcutBox
Var WantsShortcut
Var X
Var Y
Var W
Var H

; Colours: --surface, --fg, --fg-dim and --menu of src/styles/tokens.css
!macro PAINT HWND KIND
  ${If} $Dark = 1
    !if ${KIND} == text
      SetCtlColors ${HWND} 0xD6D6D6 0x1F1F1F
    !else if ${KIND} == dim
      SetCtlColors ${HWND} 0xA6A6A6 0x1F1F1F
    !else if ${KIND} == field
      SetCtlColors ${HWND} 0xD6D6D6 0x2A2A2A
    !endif
  ${Else}
    !if ${KIND} == text
      SetCtlColors ${HWND} 0x2C2C2C 0xFAFAFA
    !else if ${KIND} == dim
      SetCtlColors ${HWND} 0x565656 0xFAFAFA
    !else if ${KIND} == field
      SetCtlColors ${HWND} 0x2C2C2C 0xFFFFFF
    !endif
  ${EndIf}
!macroend

; Pixels at 100 %, made larger with the scale of the screen
!macro PLACE HWND LEFT TOP WIDTH HEIGHT
  IntOp $X ${LEFT} * $Dpi
  IntOp $X $X / 96
  IntOp $Y ${TOP} * $Dpi
  IntOp $Y $Y / 96
  IntOp $W ${WIDTH} * $Dpi
  IntOp $W $W / 96
  IntOp $H ${HEIGHT} * $Dpi
  IntOp $H $H / 96
  System::Call 'user32::SetWindowPos(p ${HWND}, p 0, i $X, i $Y, i $W, i $H, i 0x14)'
!macroend

!macro DARK_CONTROL HWND THEME
  ${If} $Dark = 1
    System::Call 'uxtheme::#133(p ${HWND}, i 1)'
    System::Call 'uxtheme::SetWindowTheme(p ${HWND}, w "${THEME}", p 0)'
  ${EndIf}
!macroend

!macro LABEL TEXT KIND LEFT TOP WIDTH HEIGHT RESULT
  ${NSD_CreateLabel} 0 0 0 0 "${TEXT}"
  Pop ${RESULT}
  !insertmacro PAINT ${RESULT} ${KIND}
  !insertmacro PLACE ${RESULT} ${LEFT} ${TOP} ${WIDTH} ${HEIGHT}
!macroend

; The text of a checkbox stays black in the dark theme, so a label shows it. The checkbox keeps it for screen readers.
!macro CHECKBOX UN TEXT TOP RESULT
  ${NSD_CreateCheckbox} 0 0 0 0 "${TEXT}"
  Pop ${RESULT}
  !insertmacro PAINT ${RESULT} text
  !insertmacro DARK_CONTROL ${RESULT} "DarkMode_Explorer"
  !insertmacro PLACE ${RESULT} 0 ${TOP} 16 20
  !insertmacro LABEL "${TEXT}" text 26 ${TOP} 450 20 $0
  ${NSD_OnClick} $0 ${UN}ToggleCheckbox
  nsDialogs::SetUserData $0 ${RESULT}
!macroend

!macro HEAD TITLE LINE
  SendMessage $Head ${WM_SETTEXT} 0 "STR:${TITLE}"
  SendMessage $HeadLine ${WM_SETTEXT} 0 "STR:${LINE}"
!macroend

!macro BUTTON ID TEXT
  GetDlgItem $0 $HWNDPARENT ${ID}
  SendMessage $0 ${WM_SETTEXT} 0 "STR:${TEXT}"
!macroend

!macro OPEN_PAGE
  nsDialogs::Create 1018
  Pop $Page
  !insertmacro PAINT $Page text
!macroend

!macro FUNCTIONS UN
  Function ${UN}Look
    ReadRegDWORD $Dark HKCU "Software\Microsoft\Windows\CurrentVersion\Themes\Personalize" "AppsUseLightTheme"
    ${If} $Dark == "0"
      StrCpy $Dark 1
      System::Call 'uxtheme::#135(i 1)'
      System::Call 'uxtheme::#133(p $HWNDPARENT, i 1)'
      System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 20, *i 1, i 4)'
      ; --surface as the colour of the title bar
      System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 35, *i 0x1F1F1F, i 4)'
    ${Else}
      StrCpy $Dark 0
      System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 35, *i 0xFAFAFA, i 4)'
    ${EndIf}
    !insertmacro PAINT $HWNDPARENT text

    System::Call 'user32::GetDpiForWindow(p $HWNDPARENT) i .s'
    Pop $Dpi
    ${If} $Dpi < 96
      StrCpy $Dpi 96
    ${EndIf}

    System::Call '*(i, i, i, i) p .r0'
    System::Call 'user32::GetWindowRect(p $HWNDPARENT, p r0)'
    System::Call '*$0(i .r1, i .r2, i .r3, i .r4)'
    System::Call 'user32::GetClientRect(p $HWNDPARENT, p r0)'
    System::Call '*$0(i, i, i .r5, i .r6)'
    System::Free $0
    ; $5 and $6: the frame around the client area
    IntOp $3 $3 - $1
    IntOp $4 $4 - $2
    IntOp $5 $3 - $5
    IntOp $6 $4 - $6
    IntOp $W ${WINDOW_WIDTH} * $Dpi
    IntOp $W $W / 96
    IntOp $W $W + $5
    IntOp $H ${WINDOW_HEIGHT} * $Dpi
    IntOp $H $H / 96
    IntOp $H $H + $6
    IntOp $X $3 - $W
    IntOp $X $X / 2
    IntOp $X $X + $1
    IntOp $Y $4 - $H
    IntOp $Y $Y / 2
    IntOp $Y $Y + $2
    System::Call 'user32::SetWindowPos(p $HWNDPARENT, p 0, i $X, i $Y, i $W, i $H, i 0x14)'

    ; What NSIS draws around its pages: the lines, the backgrounds and its own name
    !insertmacro HIDE 1034
    !insertmacro HIDE 1035
    !insertmacro HIDE 1036
    !insertmacro HIDE 1045
    !insertmacro HIDE 1028
    !insertmacro HIDE 1256

    GetDlgItem $0 $HWNDPARENT 1039
    !insertmacro PAINT $0 text
    IntOp $1 64 * $Dpi
    IntOp $1 $1 / 96
    System::Call 'kernel32::GetModuleHandle(p 0) p .r2'
    System::Call 'comctl32::LoadIconWithScaleDown(p r2, p 103, i r1, i r1, *p .r3)'
    SendMessage $0 ${STM_SETICON} $3 0
    !insertmacro PLACE $0 32 32 64 64

    GetDlgItem $Head $HWNDPARENT 1037
    CreateFont $0 "Segoe UI Semibold" 16 400
    SendMessage $Head ${WM_SETFONT} $0 0
    !insertmacro PAINT $Head text
    !insertmacro PLACE $Head ${HEAD_LEFT} 34 396 32

    GetDlgItem $HeadLine $HWNDPARENT 1038
    !insertmacro PAINT $HeadLine dim
    !insertmacro PLACE $HeadLine ${HEAD_LEFT} 69 396 22

    GetDlgItem $0 $HWNDPARENT 1018
    !insertmacro PLACE $0 32 128 476 100

    GetDlgItem $0 $HWNDPARENT 1
    !insertmacro PAINT $0 text
    !insertmacro DARK_CONTROL $0 "DarkMode_Explorer"
    !insertmacro PLACE $0 268 240 114 32
    GetDlgItem $0 $HWNDPARENT 2
    !insertmacro PAINT $0 text
    !insertmacro DARK_CONTROL $0 "DarkMode_Explorer"
    !insertmacro PLACE $0 394 240 114 32
    ; No page goes back, but NSIS shows this button on its own
    GetDlgItem $0 $HWNDPARENT 3
    !insertmacro PLACE $0 -400 0 1 1

    ; The dotted focus and the underlined letters only show when the keyboard is used
    SendMessage $HWNDPARENT 0x127 0x30001 0
  FunctionEnd

  Function ${UN}ToggleCheckbox
    Pop $0
    nsDialogs::GetUserData $0
    Pop $1
    ${NSD_GetState} $1 $0
    ${If} $0 = ${BST_CHECKED}
      ${NSD_Uncheck} $1
    ${Else}
      ${NSD_Check} $1
    ${EndIf}
  FunctionEnd

  Function ${UN}ProgressLook
    FindWindow $Page "#32770" "" $HWNDPARENT
    !insertmacro PAINT $Page text
    !insertmacro PLACE $Page 32 128 476 100
    GetDlgItem $0 $Page 1016
    ShowWindow $0 ${SW_HIDE}
    GetDlgItem $0 $Page 1027
    ShowWindow $0 ${SW_HIDE}

    GetDlgItem $0 $Page 1004
    System::Call 'uxtheme::SetWindowTheme(p $0, w "", w "")'
    System::Call 'user32::SetWindowLong(p $0, i -20, i 0)'
    ${If} $Dark = 1
      SendMessage $0 0x409 0 0xD6D6D6
      SendMessage $0 0x2001 0 0x3A3A3A
    ${Else}
      SendMessage $0 0x409 0 0x2C2C2C
      SendMessage $0 0x2001 0 0xDEDEDE
    ${EndIf}
    System::Call 'user32::SetWindowPos(p $0, p 0, i 0, i 0, i 0, i 0, i 0x37)'
    !insertmacro PLACE $0 0 8 476 4

    GetDlgItem $0 $Page 1006
    !insertmacro PAINT $0 dim
    !insertmacro PLACE $0 0 24 476 60
  FunctionEnd
!macroend

!macro HIDE ID
  GetDlgItem $0 $HWNDPARENT ${ID}
  ShowWindow $0 ${SW_HIDE}
!macroend

!define MUI_CUSTOMFUNCTION_GUIINIT Look
!define MUI_CUSTOMFUNCTION_UNGUIINIT un.Look
!insertmacro FUNCTIONS ""
!insertmacro FUNCTIONS "un."

!macroundef MUI_PAGE_WELCOME
!macro MUI_PAGE_WELCOME
  !insertmacro MUI_UNSET MUI_PAGE_CUSTOMFUNCTION_PRE
  Page custom StartPage StartPageLeave

  Function StartPage
    Call SkipIfPassive
    ReadRegStr $Installed SHCTX "${UNINSTKEY}" "DisplayVersion"
    !insertmacro OPEN_PAGE

    !insertmacro LABEL "$(folder)" dim 0 0 476 20 $0
    ${If} $Installed == ""
      !insertmacro HEAD "$(startTitle)" "$(startLine)"
    ${Else}
      !insertmacro HEAD "$(startTitle)" "$(updateLine)"
    ${EndIf}
    ${NSD_CreateText} 0 0 0 0 "$INSTDIR"
    Pop $FolderField
    !insertmacro PAINT $FolderField field
    !insertmacro DARK_CONTROL $FolderField "DarkMode_CFD"
    !insertmacro PLACE $FolderField 0 24 350 27
    ${NSD_CreateButton} 0 0 0 0 "$(browse)"
    Pop $0
    !insertmacro PAINT $0 text
    !insertmacro DARK_CONTROL $0 "DarkMode_Explorer"
    !insertmacro PLACE $0 362 22 114 31
    ${NSD_OnClick} $0 StartPageBrowse

    !insertmacro CHECKBOX "" "$(createDesktop)" 72 $ShortcutBox
    ${If} $Installed == ""
    ${OrIf} ${FileExists} "$DESKTOP\${PRODUCTNAME}.lnk"
      ${NSD_Check} $ShortcutBox
    ${EndIf}

    !insertmacro BUTTON 1 "$(^InstallBtn)"
    nsDialogs::Show
  FunctionEnd

  Function StartPageBrowse
    Pop $0
    ${NSD_GetText} $FolderField $0
    nsDialogs::SelectFolderDialog "$(folder)" "$0"
    Pop $0
    ${If} $0 == error
      Return
    ${EndIf}
    ${GetFileName} $0 $1
    ${If} $1 != "${PRODUCTNAME}"
      StrCpy $0 "$0\${PRODUCTNAME}"
    ${EndIf}
    ${NSD_SetText} $FolderField $0
  FunctionEnd

  Function StartPageLeave
    ${NSD_GetText} $FolderField $0
    ClearErrors
    CreateDirectory $0
    ${If} ${Errors}
    ${OrIf} $0 == ""
      MessageBox MB_ICONEXCLAMATION "$(folderRefused)"
      Abort
    ${EndIf}
    !insertmacro WHOLE_PATH $0
    ${If} $Installed != ""
      !insertmacro IS_OTHER_FOLDER $INSTDIR $0 $1
      ${If} $1 = 1
        StrCpy $OldFolder $INSTDIR
      ${EndIf}
    ${EndIf}
    StrCpy $INSTDIR $0
    ${NSD_GetState} $ShortcutBox $WantsShortcut

    ; In these two modes Tauri's page about an older version shows nothing. MUI_PAGE_DIRECTORY ends them.
    StrCpy $PassiveMode 1
    StrCpy $UpdateMode 1
  FunctionEnd
!macroend

; A typed path as Windows understands it, without a backslash at its end
!macro WHOLE_PATH PATH
  System::Call 'kernel32::GetFullPathName(t "${PATH}", i ${NSIS_MAX_STRLEN}, t .s, p 0)'
  Pop ${PATH}
  StrCpy $2 ${PATH} 1 -1
  StrLen $3 ${PATH}
  ${If} $2 == "\"
  ${AndIf} $3 > 3
    StrCpy ${PATH} ${PATH} -1
  ${EndIf}
!macroend

; 1 when a file made in the one folder does not show in the other: the same folder can be written in many ways
!macro IS_OTHER_FOLDER ONE OTHER RESULT
  StrCpy ${RESULT} 0
  ${If} ${ONE} != ${OTHER}
  ${AndIf} ${FileExists} "${ONE}\*.*"
    ClearErrors
    GetTempFileName $2 "${ONE}"
    ${GetFileName} "$2" $3
    ${IfNot} ${FileExists} "${OTHER}\$3"
      StrCpy ${RESULT} 1
    ${EndIf}
    Delete "$2"
  ${EndIf}
!macroend

!macroundef MUI_PAGE_DIRECTORY
!macro MUI_PAGE_DIRECTORY
  !insertmacro MUI_UNSET MUI_PAGE_CUSTOMFUNCTION_PRE
  Page custom EndQuietModes

  Function EndQuietModes
    ${If} $WantsShortcut != ""
      StrCpy $PassiveMode 0
      StrCpy $UpdateMode 0
    ${EndIf}
    Abort
  FunctionEnd
!macroend

!macroundef MUI_PAGE_INSTFILES
!macro MUI_PAGE_INSTFILES
  !define MUI_PAGE_CUSTOMFUNCTION_SHOW ProgressLook
  !insertmacro MUI_PAGE_INIT
  !insertmacro MUI_PAGEDECLARATION_INSTFILES
!macroend

!macroundef MUI_PAGE_FINISH
!macro MUI_PAGE_FINISH
  !insertmacro MUI_UNSET MUI_PAGE_CUSTOMFUNCTION_PRE
  Page custom DonePage RunMainBinary

  Function DonePage
    Call SkipIfPassive
    !insertmacro OPEN_PAGE
    !insertmacro HEAD "$(doneTitle)" "$(doneLine)"
    !insertmacro BUTTON 1 "$(start)"
    !insertmacro BUTTON 2 "$(^CloseBtn)"
    EnableWindow $0 1
    nsDialogs::Show
  FunctionEnd
!macroend

!macroundef MUI_UNPAGE_CONFIRM
!macro MUI_UNPAGE_CONFIRM
  !insertmacro MUI_UNSET MUI_PAGE_CUSTOMFUNCTION_PRE
  !insertmacro MUI_UNSET MUI_PAGE_CUSTOMFUNCTION_SHOW
  !insertmacro MUI_UNSET MUI_PAGE_CUSTOMFUNCTION_LEAVE
  UninstPage custom un.RemovePage un.ConfirmLeave

  Function un.RemovePage
    Call un.SkipIfPassive
    !insertmacro OPEN_PAGE
    !insertmacro HEAD "$(removeTitle)" "$(removeLine)"
    !insertmacro CHECKBOX "un." "$(deleteAppData)" 0 $DeleteAppDataCheckbox
    !insertmacro BUTTON 1 "$(^UninstallBtn)"
    nsDialogs::Show
  FunctionEnd
!macroend

!macroundef MUI_UNPAGE_INSTFILES
!macro MUI_UNPAGE_INSTFILES
  !define MUI_PAGE_CUSTOMFUNCTION_SHOW un.ProgressLook
  !insertmacro MUI_UNPAGE_INIT
  !insertmacro MUI_PAGEDECLARATION_INSTFILES
!macroend

; Moves what the app keeps out of the old folder. What an earlier installation left in the new one goes aside, and a move that fails changes nothing.
!macro MOVE_KEPT
  ${If} ${FileExists} "$OldFolder\notes-data\*.*"
    ${If} ${FileExists} "$INSTDIR\notes-data\*.*"
      CreateDirectory "$INSTDIR\notes-data-earlier"
      StrCpy $R1 1
      ${While} ${FileExists} "$INSTDIR\notes-data-earlier\$R1\*.*"
        IntOp $R1 $R1 + 1
      ${EndWhile}
      Rename "$INSTDIR\notes-data" "$INSTDIR\notes-data-earlier\$R1"
    ${EndIf}
    CreateDirectory "$INSTDIR"
    ClearErrors
    Rename "$OldFolder\notes-data" "$INSTDIR\notes-data"
    ${If} ${Errors}
      ; Rename does not go to another drive
      RMDir /r "$INSTDIR\notes-data.new"
      CreateDirectory "$INSTDIR\notes-data.new"
      ClearErrors
      CopyFiles /SILENT "$OldFolder\notes-data\*.*" "$INSTDIR\notes-data.new"
      ; (asking for the errors forgets them, so what counts is whether it is there in the end)
      ${IfNot} ${Errors}
        Rename "$INSTDIR\notes-data.new" "$INSTDIR\notes-data"
      ${EndIf}
      ${IfNot} ${FileExists} "$INSTDIR\notes-data\*.*"
        RMDir /r "$INSTDIR\notes-data.new"
        MessageBox MB_OK|MB_ICONSTOP "$(dataNotMoved)" /SD IDOK
        SetErrorLevel 1
        Abort
      ${EndIf}
      RMDir /r "$OldFolder\notes-data"
    ${EndIf}
  ${EndIf}
!macroend

; The app can close before its pass-cli is done: that gets ten seconds to end its work, and is closed then
!macro END_CLI FOLDER
  ${If} ${FileExists} "${FOLDER}\pass-cli\notes-pass.exe"
    StrCpy $R1 0
    ${Do}
      ClearErrors
      FileOpen $R2 "${FOLDER}\pass-cli\notes-pass.exe" a
      ${IfNot} ${Errors}
        FileClose $R2
        ${ExitDo}
      ${EndIf}
      Sleep 500
      IntOp $R1 $R1 + 1
    ${LoopUntil} $R1 = 20
    !insertmacro CheckIfAppIsRunning "${FOLDER}\pass-cli\notes-pass.exe" "${PRODUCTNAME}"
  ${EndIf}
!macroend

; Into another folder than before: what the app keeps moves along, then the copy in the old one goes
!macro NSIS_HOOK_PREINSTALL
  !insertmacro CheckIfAppIsRunning "$INSTDIR\${MAINBINARYNAME}.exe" "${PRODUCTNAME}"
  !insertmacro END_CLI "$INSTDIR"
  ${If} $OldFolder != ""
    !insertmacro CheckIfAppIsRunning "$OldFolder\${MAINBINARYNAME}.exe" "${PRODUCTNAME}"
    !insertmacro END_CLI "$OldFolder"
    !insertmacro MOVE_KEPT
    ExecWait '"$OldFolder\uninstall.exe" /S _?=$OldFolder'
    Delete "$OldFolder\uninstall.exe"
    RMDir "$OldFolder"
  ${EndIf}
!macroend

; Programs Windows makes no error report of: one could have a part of their memory in it
!define NO_REPORTS "Software\Microsoft\Windows\Windows Error Reporting\ExcludedApplications"

; With what the app keeps the session at Proton goes too; without a connection only the one here
!macro NSIS_HOOK_PREUNINSTALL
  !insertmacro CheckIfAppIsRunning "$INSTDIR\${MAINBINARYNAME}.exe" "${PRODUCTNAME}"
  !insertmacro END_CLI "$INSTDIR"
  ${If} $UpdateMode <> 1
  ${AndIf} $DeleteAppDataCheckboxState = 1
  ${AndIf} ${FileExists} "$INSTDIR\notes-data\session\*.*"
    System::Call 'kernel32::SetEnvironmentVariable(t "PROTON_PASS_SESSION_DIR", t "$INSTDIR\notes-data\session")'
    nsExec::Exec /TIMEOUT=20000 '"$INSTDIR\pass-cli\notes-pass.exe" logout'
    Pop $0
  ${EndIf}
!macroend

; What the app keeps is beside the program (storage.rs)
!macro NSIS_HOOK_POSTUNINSTALL
  ${If} $UpdateMode <> 1
    DeleteRegValue HKCU "${NO_REPORTS}" "${MAINBINARYNAME}.exe"
    DeleteRegValue HKCU "${NO_REPORTS}" "notes-pass.exe"
    ; What Windows knows of the notifications (reminders.rs)
    DeleteRegKey HKCU "Software\Classes\AppUserModelId\eu.akoos.notes.reminders"
    DeleteRegKey HKCU "Software\Classes\CLSID\{7C0B1E5D-3A52-4F0E-9D6B-52F4A1C8E730}"
    ${If} $DeleteAppDataCheckboxState = 1
      RMDir /r "$INSTDIR\notes-data"
      RMDir /r "$INSTDIR\notes-data-earlier"
      RMDir "$INSTDIR"
    ${EndIf}
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ; The first builds had Proton's own there
  Delete "$INSTDIR\pass-cli\pass-cli.exe"
  WriteRegDWORD HKCU "${NO_REPORTS}" "${MAINBINARYNAME}.exe" 1
  WriteRegDWORD HKCU "${NO_REPORTS}" "notes-pass.exe" 1
  ; A silent installation does not keep it, and the uninstaller would then ask for a language
  WriteRegStr HKCU "${MANUPRODUCTKEY}" "Installer Language" $LANGUAGE
  ${If} $WantsShortcut = 1
    Call CreateOrUpdateDesktopShortcut
  ${EndIf}
  SetAutoClose true
!macroend
