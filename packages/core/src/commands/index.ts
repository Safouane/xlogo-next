// SPDX-License-Identifier: Apache-2.0
import type { Command } from '../command';
import { controlCommands, timeCommands } from './control';
import { fileCommands } from './file';
import { listCommands } from './list';
import { logicCommands } from './logic';
import { mathCommands } from './math';
import { turtleCommands } from './turtle';
import { textCommands, workspaceCommands } from './workspace';

export { lgoText, loadLgo } from './file';

/** Every command the engine implements in this phase. */
export const coreCommands: readonly Command[] = [
  ...mathCommands,
  ...logicCommands,
  ...listCommands,
  ...controlCommands,
  ...workspaceCommands,
  ...textCommands,
  ...timeCommands,
  ...fileCommands,
  ...turtleCommands,
];
