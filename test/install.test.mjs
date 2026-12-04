import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { installPlugin } from '../scripts/install.mjs';
import { uninstallPlugin } from '../scripts/uninstall.mjs';

test('installPlugin and uninstallPlugin manage plugin files and config cleanly without losing user data by default', () => {
  const fakeHome = mkdtempSync(join(tmpdir(), 'agy-iprompt-home-'));
  try {
    const installed = installPlugin({ home: fakeHome });
    assert.equal(installed.ok, true);
    assert.ok(existsSync(join(installed.installedDir, 'plugin.json')));
    assert.ok(existsSync(join(installed.installedDir, 'sidecars', 'prompt-host', 'sidecar.json')));
    assert.ok(existsSync(installed.dataDir));

    const cfgAfterInstall = JSON.parse(readFileSync(installed.configPath, 'utf8'));
    assert.equal(cfgAfterInstall.plugins['agy-iprompt'].enabled, true);

    const uninstalled = uninstallPlugin({ home: fakeHome, purgeData: false });
    assert.equal(uninstalled.ok, true);
    assert.equal(existsSync(installed.installedDir), false);
    assert.equal(existsSync(installed.dataDir), true);

    const cfgAfterUninstall = JSON.parse(readFileSync(installed.configPath, 'utf8'));
    assert.equal(Object.hasOwn(cfgAfterUninstall.plugins, 'agy-iprompt'), false);
  } finally {
    rmSync(fakeHome, { recursive: true, force: true });
  }
});
