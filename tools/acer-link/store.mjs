// SPDX-License-Identifier: Apache-2.0
// Where the laptop link keeps its key, jobs, files and results: tools/acer-link/data,
// which git ignores. XLOGO_LINK_DATA overrides it, for tests.
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const dataDir = process.env.XLOGO_LINK_DATA ?? join(dirname(fileURLToPath(import.meta.url)), 'data');
const configFile = join(dataDir, 'config.json');

export const DEFAULT_PORT = 8765;

/** The link's settings, created with a new random key on first use. */
export function readConfig() {
  if (!existsSync(configFile)) {
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(configFile, JSON.stringify({ key: randomBytes(24).toString('base64url'), port: DEFAULT_PORT }, null, 2));
  }
  return JSON.parse(readFileSync(configFile, 'utf8'));
}
