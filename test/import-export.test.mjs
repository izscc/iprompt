import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createIPromptStore } from '../lib/store.mjs';
import { applyImport, exportData, previewImport } from '../lib/import-export.mjs';

test('import/export supports JSON, Markdown, and multiline RFC-4180 CSV with conflict strategies and backup', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-iprompt-io-'));
  try {
    const store = createIPromptStore(dir, { seedStarters: false });
    store.upsertPrompt({
      title: '代码审查',
      keywords: ['review', 'cr'],
      tags: ['研发'],
      content: '第一行要求\n第二行要求',
      pinned: true
    });

    // 1. Markdown export & preview merge
    const mdExport = exportData(store, { format: 'markdown' });
    assert.ok(mdExport.content.includes('## 代码审查'));
    assert.ok(mdExport.content.includes('> keywords: review, cr'));

    const mdIncoming = `
## 代码审查
> keywords: cr, new
> tags: 研发

更新后的正文

---

## 写周报
> keywords: weekly, 周报
> tags: 办公
> pinned: true

请按三段式整理周报
`;

    const mergePreview = previewImport(store.getPrompts(), mdIncoming, { format: 'auto', strategy: 'merge' });
    assert.equal(mergePreview.format, 'markdown');
    assert.equal(mergePreview.toAdd, 1);
    assert.equal(mergePreview.toSkip, 1);
    assert.equal(mergePreview.toUpdate, 0);

    const mergeRes = applyImport(store, mdIncoming, { format: 'auto', strategy: 'merge' });
    assert.equal(mergeRes.added, 1);
    assert.equal(store.getPrompts().length, 2);
    assert.equal(store.getPrompts().find(p => p.title === '代码审查').content, '第一行要求\n第二行要求');

    // 2. Overwrite strategy updates both same-title prompts & creates backup
    const overwriteRes = applyImport(store, mdIncoming, { format: 'markdown', strategy: 'overwrite' });
    assert.equal(overwriteRes.updated, 2);
    assert.ok(overwriteRes.backupPath && existsSync(overwriteRes.backupPath));
    assert.equal(store.getPrompts().find(p => p.title === '代码审查').content, '更新后的正文');

    // 3. CSV round-trip with multiline content
    const csvExport = exportData(store, { format: 'csv' });
    assert.ok(csvExport.content.startsWith('\uFEFFtitle,keywords,tags,content,pinned,insertMode'));
    const csvPreview = previewImport([], csvExport.content, { format: 'csv', strategy: 'replace' });
    assert.equal(csvPreview.parsedCount, 2);

    // 4. JSON full backup & replace strategy
    store.recordHistory({ content: '历史记录条目 A', project: 'iprompt' });
    const jsonExport = exportData(store, { format: 'json', includeHistory: true, includeSettings: true });
    const store2 = createIPromptStore(join(dir, 'second'), { seedStarters: false });
    const replaceRes = applyImport(store2, jsonExport.content, {
      format: 'json',
      strategy: 'replace',
      importHistory: true,
      importSettings: true
    });
    assert.equal(replaceRes.added, 2);
    assert.equal(replaceRes.historyAdded, 1);
    assert.equal(store2.getPrompts().length, 2);
    assert.equal(store2.getHistory().length, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
