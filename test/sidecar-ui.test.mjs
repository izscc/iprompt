import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { startSidecarWebUi } from '../lib/sidecar-ui.mjs';

function getFreePort() {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(err => (err ? reject(err) : resolve(port)));
    });
    s.on('error', reject);
  });
}

test('startSidecarWebUi enforces token auth and serves Aux Pane HTML and status endpoints', async () => {
  const port = await getFreePort();
  let enabled = true;
  const close = await startSidecarWebUi({
    version: '1.0.0',
    port,
    token: 'secret-test-token',
    getStatus: () => ({ connected: true, connectedWindows: 1, promptCount: 5, historyCount: 2, pinnedHistoryCount: 1, enabled }),
    onOpenWorkbench: () => true,
    onUpdateSettings: patch => {
      if (typeof patch?.enabled === 'boolean') enabled = patch.enabled;
      return { enabled };
    }
  });

  try {
    const htmlRes = await fetch(`http://127.0.0.1:${port}/`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.ok(html.includes('iPrompt'));

    const unauth = await fetch(`http://127.0.0.1:${port}/api/status`);
    assert.equal(unauth.status, 401);

    const statusRes = await fetch(`http://127.0.0.1:${port}/api/status`, {
      headers: { 'X-Sidecar-Token': 'secret-test-token' }
    });
    assert.equal(statusRes.status, 200);
    const statusJson = await statusRes.json();
    assert.equal(statusJson.promptCount, 5);
    assert.equal(statusJson.enabled, true);

    const toggleRes = await fetch(`http://127.0.0.1:${port}/api/settings`, {
      method: 'POST',
      headers: { 'X-Sidecar-Token': 'secret-test-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: false })
    });
    assert.equal(toggleRes.status, 200);
    assert.equal(enabled, false);
  } finally {
    await close();
  }
});
