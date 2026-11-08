; SPDX-License-Identifier: Apache-2.0
;
; Refuses to install on a Windows build older than XLogo-Next supports, and says
; so in the user's language. docs/windows-support.md records how the minimum was
; chosen.
;
; The translations other than English are provisional drafts, to be replaced by
; the translation pipeline (specification section 10.4).
;
; /SimulateWindowsBuild=N is a test hook. It can only lower the detected build,
; so the worst it can do is refuse an installation. /SimulateUiLanguage=N picks
; the language of the refusal message, for the same tests.

!include "LogicLib.nsh"
!include "FileFunc.nsh"

!define XLOGO_MIN_WINDOWS_BUILD 10240
!define XLOGO_EXIT_WINDOWS_TOO_OLD 3

!macro customInit
  ReadRegStr $R0 HKLM "SOFTWARE\Microsoft\Windows NT\CurrentVersion" "CurrentBuildNumber"

  ${GetParameters} $R1
  ClearErrors
  ${GetOptions} $R1 "/SimulateWindowsBuild=" $R2
  ${IfNot} ${Errors}
  ${AndIf} $R0 != ""
  ${AndIf} $R2 < $R0
    StrCpy $R0 $R2
  ${EndIf}

  ; A missing value means the check cannot tell, so it does not block.
  ${If} $R0 != ""
  ${AndIf} $R0 < ${XLOGO_MIN_WINDOWS_BUILD}
    System::Call 'kernel32::GetUserDefaultUILanguage() i .r1'
    ${GetParameters} $R4
    ClearErrors
    ${GetOptions} $R4 "/SimulateUiLanguage=" $R5
    ${IfNot} ${Errors}
      StrCpy $1 $R5
    ${EndIf}
    IntOp $R1 $1 & 0x3FF

    StrCpy $R3 "XLogo-Next needs Windows 10 or Windows 11.$\r$\n$\r$\nThis computer has Windows build $R0. Please update it to Windows 10 (build ${XLOGO_MIN_WINDOWS_BUILD}) or later, then run this installer again."
    ${If} $R1 = 0x01
      StrCpy $R3 "يتطلب XLogo-Next نظام Windows 10 أو Windows 11.$\r$\n$\r$\nيعمل هذا الحاسوب بالإصدار $R0 من Windows. يرجى تحديثه إلى Windows 10 (الإصدار ${XLOGO_MIN_WINDOWS_BUILD}) أو أحدث، ثم تشغيل برنامج التثبيت هذا مرة أخرى."
    ${ElseIf} $R1 = 0x03
      StrCpy $R3 "XLogo-Next necessita Windows 10 o Windows 11.$\r$\n$\r$\nAquest ordinador té la compilació $R0 de Windows. Actualitzeu-lo a Windows 10 (compilació ${XLOGO_MIN_WINDOWS_BUILD}) o posterior i torneu a executar aquest instal·lador."
    ${ElseIf} $R1 = 0x07
      StrCpy $R3 "XLogo-Next benötigt Windows 10 oder Windows 11.$\r$\n$\r$\nDieser Computer verwendet Windows-Build $R0. Bitte aktualisieren Sie ihn auf Windows 10 (Build ${XLOGO_MIN_WINDOWS_BUILD}) oder neuer und starten Sie dieses Installationsprogramm erneut."
    ${ElseIf} $R1 = 0x08
      StrCpy $R3 "Το XLogo-Next απαιτεί Windows 10 ή Windows 11.$\r$\n$\r$\nΑυτός ο υπολογιστής έχει την έκδοση δομής $R0 των Windows. Ενημερώστε τον σε Windows 10 (δομή ${XLOGO_MIN_WINDOWS_BUILD}) ή νεότερη έκδοση και εκτελέστε ξανά αυτό το πρόγραμμα εγκατάστασης."
    ${ElseIf} $R1 = 0x0A
      StrCpy $R3 "XLogo-Next necesita Windows 10 o Windows 11.$\r$\n$\r$\nEste equipo tiene la compilación $R0 de Windows. Actualícelo a Windows 10 (compilación ${XLOGO_MIN_WINDOWS_BUILD}) o posterior y vuelva a ejecutar este instalador."
    ${ElseIf} $R1 = 0x0C
      StrCpy $R3 "XLogo-Next nécessite Windows 10 ou Windows 11.$\r$\n$\r$\nCet ordinateur utilise la build $R0 de Windows. Mettez-le à jour vers Windows 10 (build ${XLOGO_MIN_WINDOWS_BUILD}) ou une version plus récente, puis relancez ce programme d'installation."
    ${ElseIf} $R1 = 0x0E
      StrCpy $R3 "Az XLogo-Next futtatásához Windows 10 vagy Windows 11 szükséges.$\r$\n$\r$\nEzen a számítógépen a Windows $R0 buildszáma fut. Frissítse Windows 10-re (${XLOGO_MIN_WINDOWS_BUILD}. build) vagy újabb verzióra, majd futtassa újra ezt a telepítőt."
    ${ElseIf} $R1 = 0x10
      StrCpy $R3 "XLogo-Next richiede Windows 10 o Windows 11.$\r$\n$\r$\nQuesto computer usa la build $R0 di Windows. Aggiornalo a Windows 10 (build ${XLOGO_MIN_WINDOWS_BUILD}) o successivo, quindi esegui di nuovo questo programma di installazione."
    ${ElseIf} $R1 = 0x16
      StrCpy $R3 "O XLogo-Next precisa do Windows 10 ou do Windows 11.$\r$\n$\r$\nEste computador usa a compilação $R0 do Windows. Atualize-o para o Windows 10 (compilação ${XLOGO_MIN_WINDOWS_BUILD}) ou posterior e execute este instalador novamente."
    ${EndIf}

    ${If} $R1 = 0x01
      MessageBox MB_OK|MB_ICONSTOP|MB_TOPMOST|MB_RTLREADING|MB_RIGHT "$R3" /SD IDOK
    ${Else}
      MessageBox MB_OK|MB_ICONSTOP|MB_TOPMOST "$R3" /SD IDOK
    ${EndIf}
    SetErrorLevel ${XLOGO_EXIT_WINDOWS_TOO_OLD}
    Quit
  ${EndIf}
!macroend
