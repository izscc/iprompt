import test from 'node:test';
import assert from 'node:assert/strict';
import { buildClientBundle, isHubTarget } from '../lib/native-host.mjs';

test('buildClientBundle produces syntactically valid JS without ESM syntax leftovers', () => {
  const { source, bundleHash } = buildClientBundle({
    version: '1.0.0',
    dataDir: '/tmp/agy-iprompt',
    snapshot: { revision: 1, prompts: [], history: [], settings: { enabled: true } }
  });

  assert.equal(bundleHash.length, 16);
  assert.doesNotThrow(() => new Function(source));
  assert.ok(source.includes('__agyIPromptHost'));
  assert.ok(source.includes('data-agy-iprompt-root'));
  assert.ok(!source.includes('__agyPowertoolsHost'));
  assert.ok(source.includes('startNewPromptDraft'));
  assert.ok(source.includes('.agy-iprompt-list-popover .agy-iprompt-scroll'));
  assert.ok(source.includes('.agy-iprompt-row-meta .agy-iprompt-pill'));
  assert.ok(source.includes('extractProjectNameFromTitle'));
});

test('isHubTarget identifies Antigravity loopback http and https page targets only', () => {
  assert.equal(isHubTarget({ type: 'page', url: 'https://127.0.0.1:54321/c/abc', title: 'iprompt - Antigravity' }), true);
  assert.equal(isHubTarget({ type: 'page', url: 'http://127.0.0.1:54321/c/abc', title: 'iprompt - Antigravity' }), true);
  assert.equal(isHubTarget({ type: 'page', url: 'http://localhost:54321/customizations', title: 'Antigravity' }), true);
  assert.equal(isHubTarget({ type: 'page', url: 'https://localhost:54321/customizations', title: 'Antigravity' }), true);
  assert.equal(isHubTarget({ type: 'page', url: 'http://[::1]:54321/', title: 'Antigravity' }), true);
  assert.equal(isHubTarget({ type: 'iframe', url: 'http://127.0.0.1:54321/', title: 'Antigravity' }), false);
  assert.equal(isHubTarget({ type: 'page', url: 'http://example.com/', title: 'Antigravity' }), false);
  assert.equal(isHubTarget({ type: 'page', url: 'https://example.com/', title: 'Antigravity' }), false);
});
