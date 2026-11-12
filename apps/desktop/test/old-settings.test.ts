// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { argbToHex, readOldSettings } from '../src/old-settings';

describe("importing old XLogo's settings (9.4)", () => {
  it('turns signed ARGB integers into colours', () => {
    expect(argbToHex('-16777216')).toBe('#000000');
    expect(argbToHex('-1')).toBe('#ffffff');
    expect(argbToHex('-65536')).toBe('#ff0000');
    expect(argbToHex('16711935')).toBe('#ff00ff');
    expect(argbToHex('blue')).toBeUndefined();
  });

  it('imports what applies and skips the rest', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<xlogo>
  <lang value="fr"/>
  <speed value="3"/>
  <tcp_port value="2001"/>
  <turtle_shape value="4"/>
  <max_number_turtle value="32"/>
  <pen_shape value="1"/>
  <cleanscreen_leaving_editor value="true"/>
  <clear_variables_closing_editor value="false"/>
  <pen_width_max value="-1"/>
  <pen_color value="-65536"/>
  <screen_color value="-1"/>
  <font name="Courier New" size="14"/>
  <width value="1200"/>
  <height value="900"/>
  <memory value="128"/>
  <quality value="1"/>
  <looknfeel value="metal"/>
  <syntax_highlighting value="false"/>
  <startup_files><file value="C:\\lib\\shapes.lgo"/><file value="notes.txt"/></startup_files>
</xlogo>`;
    expect(readOldSettings(xml)).toEqual({
      language: 'fr',
      tcpPort: 2001,
      turtleShape: 4,
      maxTurtles: 32,
      penShape: 1,
      clearScreenOnEditorClose: true,
      clearVariablesOnEditorClose: false,
      maxPenWidth: -1,
      penColor: '#ff0000',
      screenColor: '#ffffff',
      codeFont: 'Courier New',
      codeFontSize: 14,
      drawingWidth: 1200,
      drawingHeight: 900,
      drawingQuality: 1,
      syntaxHighlighting: false,
      startupFiles: ['C:\\lib\\shapes.lgo'],
    });
  });

  it('drops values out of range and ignores a damaged file', () => {
    expect(readOldSettings('<xlogo><turtle_shape value="12"/><lang value="eo"/><width value="big"/></xlogo>')).toEqual({});
    expect(readOldSettings('not xml at all')).toEqual({});
  });
});
