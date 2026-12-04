import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createIPromptStore } from '../lib/store.mjs';

test('store seeds starters once, persists CRUD atomically, and does not re-seed after delete-all', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-iprompt-store-'));
  try {
    const store1 = createIPromptStore(dir, { seedStarters: true });
    assert.ok(store1.getPrompts().length >= 5);

    const created = store1.upsertPrompt({
      title: '自定义测试模板',
      keywords: ['custom', '测试'],
      tags: ['单测'],
      content: '请输出最小复现步骤',
      pinned: true
    });
    assert.ok(created.id.startsWith('prm_'));

    const used = store1.recordPromptUse(created.id);
    assert.equal(used.useCount, 1);
    assert.ok(used.lastUsedAt > 0);

    // Delete all prompts and re-open store -> must stay empty (no re-seeding)
    for (const p of store1.getPrompts()) {
      store1.deletePrompt(p.id);
    }
    assert.equal(store1.getPrompts().length, 0);

    const store2 = createIPromptStore(dir, { seedStarters: true });
    assert.equal(store2.getPrompts().length, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('history deduplicates, pins to top permanently, evicts only unpinned beyond cap, and promotes to prompt', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-iprompt-hist-'));
  try {
    const store = createIPromptStore(dir, { seedStarters: false });
    store.updateSettings({ maxUnpinnedHistory: 10 });

    const pinnedItem = store.recordHistory({ content: '我最常用的收藏指令', project: 'iprompt' });
    store.togglePinHistory(pinnedItem.id);

    // Record 15 distinct unpinned messages
    for (let i = 1; i <= 15; i++) {
      store.recordHistory({ content: `普通消息 #${i}`, project: 'iprompt' });
    }

    const hist = store.getHistory();
    const pinned = hist.filter(h => h.pinned);
    const unpinned = hist.filter(h => !h.pinned);
    assert.equal(pinned.length, 1);
    assert.equal(pinned[0].content, '我最常用的收藏指令');
    assert.equal(unpinned.length, 10);

    // Re-sending pinned message increments useCount and preserves pinned status
    const deduped = store.recordHistory({ content: '我最常用的收藏指令', project: 'Copool' });
    assert.equal(deduped.id, pinnedItem.id);
    assert.equal(deduped.pinned, true);
    assert.equal(deduped.useCount, 2);

    // Promote pinned history to Prompt
    const promoted = store.promoteHistoryToPrompt(pinnedItem.id);
    assert.equal(promoted.content, '我最常用的收藏指令');
    assert.ok(promoted.tags.includes('来自历史'));

    // Clear unpinned keeps pinned intact
    const cleared = store.clearUnpinnedHistory();
    assert.equal(cleared.removed, 10);
    assert.equal(cleared.remaining, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
