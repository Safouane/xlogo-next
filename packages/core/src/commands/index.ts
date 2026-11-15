// SPDX-License-Identifier: Apache-2.0
import type { Command } from '../command';
import { controlCommands, timeCommands } from './control';
import { fileCommands } from './file';
import { listCommands } from './list';
import { controlCommands as onScreenControlCommands } from './controls';
import { logicCommands } from './logic';
import { netCommands } from './net';
import { soundCommands } from './sound';
import { mathCommands } from './math';
import { graphicsCommands } from './graphics';
import { interfaceCommands } from './interface';
import { textCommands, workspaceCommands } from './workspace';

export { lgoText, loadLgo } from './file';
export { controlAction } from './controls';
export { colorInput } from './graphics';

/** Every command the engine implements in this phase. */
export const coreCommands: readonly Command[] = [
  ...mathCommands,
  ...logicCommands,
  ...listCommands,
  ...controlCommands,
  ...workspaceCommands,
  ...textCommands,
  ...interfaceCommands,
  ...timeCommands,
  ...fileCommands,
  ...graphicsCommands,
  ...soundCommands,
  ...onScreenControlCommands,
  ...netCommands,
];
