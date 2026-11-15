// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test';
import { launch, type RunningApp } from './app';

/**
 * The network test with the reference laptop (plan step 8), run by hand with
 * the laptop's `net-test` job:
 *
 *   node tools/acer-link/cli.mjs submit net-test
 *   ACER_ADDRESS=192.168.x.y npx playwright test acer-network
 *
 * XLogo-Next on this PC sends, runs instructions and chats with XLogo-Next on
 * the laptop over Wi-Fi on port 1948, then listens while the laptop sends to
 * it. Both computers may first show a Windows Firewall prompt (decision N2).
 * Skipped unless ACER_ADDRESS is set.
 */

const acer = process.env.ACER_ADDRESS ?? '';
test.skip(acer === '', 'Set ACER_ADDRESS to run the network test with the laptop.');
test.setTimeout(10 * 60_000);

/** Runs a command until it ends without an error, as the laptop may not be listening yet. */
async function untilAccepted(app: RunningApp, command: string, minutes: number): Promise<void> {
  const errors = app.page.locator('#history .error');
  const until = Date.now() + minutes * 60_000;
  for (;;) {
    const before = await errors.count();
    await app.page.locator('#command').fill(command);
    await app.page.locator('#command').press('Enter');
    await expect(app.page.locator('#status')).not.toHaveText(/…$/, { timeout: 60_000 });
    if ((await errors.count()) === before) return;
    if (Date.now() > until) throw new Error(`Not accepted in ${minutes} minutes: ${command}`);
    await app.page.waitForTimeout(2000);
  }
}

test('XLogo-Next on this PC and on the laptop talk both ways over Wi-Fi (6.19, 9.3)', async () => {
  const xlogo = await launch({ settings: { language: 'fr', theme: 'light', tcpPort: 1948 } });
  try {
    // The laptop's program listens three times; the first may wait for its firewall prompt.
    await untilAccepted(xlogo, `ecris envoietcp "${acer} [bonjour depuis le PC]`, 5);
    expect((await xlogo.history()).at(-1)).toBe('OK');
    await untilAccepted(xlogo, `executetcp "${acer} [ouvreflux 1 "net-execute.txt ecrisligneflux 1 [execute recu] fermeflux 1]`, 1);
    await untilAccepted(xlogo, `chattcp "${acer} [Coucou depuis le PC]`, 1);
    // Then the laptop sends to this PC, which may show its own firewall prompt first.
    await xlogo.page.locator('#command').fill('ecoutetcp');
    await xlogo.page.locator('#command').press('Enter');
    await expect.poll(() => xlogo.history(), { timeout: 5 * 60_000 }).toContain('bonjour depuis l Acer');
  } finally {
    await xlogo.close();
  }
});
