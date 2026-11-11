// SPDX-License-Identifier: Apache-2.0
import type { MenuDescription, MenuEntry } from '@xlogo-next/host-api';
import type { Translator, UiKey } from '@xlogo-next/locales';

/**
 * The native menus of section 8.1, in the active language. Entries whose
 * feature arrives in a later step of the interface phase are shown disabled.
 */
export function describeMenu(t: Translator, version: string): MenuDescription {
  const item = (id: string, key: UiKey, options: Partial<MenuEntry> = {}): MenuEntry => ({ id, label: t(key), ...options });
  const later = { enabled: false } as const;
  const separator: MenuEntry = { separator: true };
  return {
    entries: [
      {
        label: t('menu.file'),
        submenu: [
          item('new', 'menu.file.new', { accelerator: 'CmdOrCtrl+N', ...later }),
          item('open', 'menu.file.open', { accelerator: 'CmdOrCtrl+O', ...later }),
          item('save', 'menu.file.save', { accelerator: 'CmdOrCtrl+S', ...later }),
          item('saveAs', 'menu.file.saveAs', later),
          separator,
          {
            label: t('menu.file.capture'),
            submenu: [item('captureSave', 'menu.file.capture.save', later), item('capturePrint', 'menu.file.capture.print', later), item('captureCopy', 'menu.file.capture.copy', later)],
          },
          { label: t('menu.file.text'), submenu: [item('textSaveAs', 'menu.file.text.saveAs', later)] },
          separator,
          item('quit', 'menu.file.quit'),
        ],
      },
      {
        label: t('menu.edit'),
        submenu: [
          { role: 'cut', label: t('menu.edit.cut') },
          { role: 'copy', label: t('menu.edit.copy') },
          { role: 'paste', label: t('menu.edit.paste') },
          separator,
          { role: 'selectAll', label: t('menu.edit.selectAll') },
        ],
      },
      {
        label: t('menu.tools'),
        submenu: [
          item('penColor', 'menu.tools.penColor', later),
          item('screenColor', 'menu.tools.screenColor', later),
          separator,
          item('startupFiles', 'menu.tools.startupFiles', later),
          item('codeTranslator', 'menu.tools.codeTranslator', later),
          item('procedureEraser', 'menu.tools.procedureEraser', later),
          item('scene3d', 'menu.tools.scene3d'),
          separator,
          item('preferences', 'menu.tools.preferences'),
        ],
      },
      {
        label: t('menu.help'),
        submenu: [
          item('manual', 'menu.help.manual', { accelerator: 'F1', ...later }),
          item('licence', 'menu.help.licence'),
          item('translate', 'menu.help.translate', later),
          item('diagnostics', 'menu.help.diagnostics'),
          separator,
          item('about', 'menu.help.about'),
        ],
      },
    ],
    texts: {
      ok: t('dialog.ok'),
      close: t('dialog.close'),
      aboutTitle: t('menu.help.about'),
      aboutVersion: t('about.version', { version }),
      aboutAttribution: t('about.attribution'),
      licenceTitle: t('menu.help.licence'),
      licenceHeading: t('licence.heading'),
      licenceBody: t('licence.body'),
      diagnosticsTitle: t('menu.help.diagnostics'),
      diagnosticsHeading: t('diagnostics.heading'),
      diagnosticsSavedTo: t('diagnostics.savedTo'),
      diagnosticsCopy: t('diagnostics.copy'),
      diagnosticsOpenFolder: t('diagnostics.openFolder'),
    },
  };
}
