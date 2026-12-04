import { sanitizeHistoryItem, sanitizePromptItem, sanitizeSettings, sanitizeStringList, SCHEMA_VERSION } from './store.mjs';

function stripBom(text) {
  return String(text || '').replace(/^\uFEFF/, '');
}

export function detectImportFormat(rawText, filename = '') {
  const lowerName = String(filename || '').toLowerCase();
  if (lowerName.endsWith('.json')) return 'json';
  if (lowerName.endsWith('.md') || lowerName.endsWith('.markdown')) return 'markdown';
  if (lowerName.endsWith('.csv')) return 'csv';

  const trimmed = stripBom(rawText).trim();
  if (!trimmed) return 'json';
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) return 'json';
  if (/^#{1,3}\s+/m.test(trimmed)) return 'markdown';
  const firstLine = trimmed.split(/\r?\n/)[0] || '';
  if (firstLine.includes(',') && /(?:title|content|prompt|标题|正文)/i.test(firstLine)) return 'csv';
  return 'markdown';
}

export function parseCsvRows(rawText) {
  const text = stripBom(rawText);
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter(r => r.some(cell => String(cell).trim() !== ''));
}

function parseJsonImport(rawText) {
  const parsed = JSON.parse(stripBom(rawText));
  let rawItems = [];
  let rawHistory = [];
  let rawSettings = null;

  if (Array.isArray(parsed)) {
    rawItems = parsed;
  } else if (parsed && typeof parsed === 'object') {
    if (Array.isArray(parsed.prompts)) rawItems = parsed.prompts;
    else if (Array.isArray(parsed.items)) rawItems = parsed.items;
    else if (parsed.title || parsed.content) rawItems = [parsed];

    if (Array.isArray(parsed.history)) rawHistory = parsed.history;
    if (parsed.settings && typeof parsed.settings === 'object' && !Array.isArray(parsed.settings)) {
      rawSettings = parsed.settings;
    }
  } else {
    throw new Error('JSON 内容不是有效的 Prompt 集合');
  }

  const now = Date.now();
  const entries = [];
  let invalidCount = 0;
  for (const item of rawItems) {
    const clean = sanitizePromptItem(item, now);
    if (clean) entries.push(clean);
    else invalidCount++;
  }
  const historyEntries = rawHistory.map(h => sanitizeHistoryItem(h, now)).filter(Boolean);
  return { entries, invalidCount, historyEntries, importedSettings: rawSettings };
}

function parseMarkdownImport(rawText) {
  const text = stripBom(rawText).replace(/\r\n/g, '\n');
  const lines = text.split('\n');
  const sections = [];
  let current = null;

  for (const line of lines) {
    const heading = /^##\s+(.+?)\s*$/.exec(line);
    if (heading) {
      if (current) sections.push(current);
      current = { title: heading[1].trim(), metaLines: [], bodyLines: [], readingMeta: true };
      continue;
    }
    if (!current) continue;
    if (current.readingMeta) {
      if (!line.trim()) continue;
      if (/^>\s*(?:keywords|tags|pinned|insertMode|关键词|标签|置顶)\s*[:：]/i.test(line)) {
        current.metaLines.push(line);
        continue;
      }
      current.readingMeta = false;
    }
    current.bodyLines.push(line);
  }
  if (current) sections.push(current);

  const now = Date.now();
  const entries = [];
  let invalidCount = 0;

  for (const sec of sections) {
    let keywords = [];
    let tags = [];
    let pinned = false;
    let insertMode = 'default';

    for (const meta of sec.metaLines) {
      const m = /^>\s*([a-zA-Z\u4e00-\u9fa5]+)\s*[:：]\s*(.*)$/.exec(meta);
      if (!m) continue;
      const key = m[1].toLowerCase();
      const val = m[2].trim();
      if (key === 'keywords' || key === '关键词') keywords = sanitizeStringList(val);
      else if (key === 'tags' || key === '标签') tags = sanitizeStringList(val);
      else if (key === 'pinned' || key === '置顶') pinned = /^(true|1|yes|是)$/i.test(val);
      else if (key === 'insertmode') insertMode = ['default', 'replace', 'append'].includes(val) ? val : 'default';
    }

    // Strip trailing markdown horizontal rules separating entries
    let body = sec.bodyLines.join('\n').trim();
    body = body.replace(/\n+---\s*$/, '').trim();
    const clean = sanitizePromptItem({
      title: sec.title,
      keywords,
      tags,
      content: body,
      pinned,
      insertMode
    }, now);
    if (clean && clean.content.trim()) entries.push(clean);
    else invalidCount++;
  }

  return { entries, invalidCount, historyEntries: [], importedSettings: null };
}

function parseCsvImport(rawText) {
  const rows = parseCsvRows(rawText);
  if (rows.length < 2) {
    throw new Error('CSV 至少需要包含表头与一行数据');
  }

  const headerMap = {};
  rows[0].forEach((col, i) => {
    const k = String(col || '').trim().toLowerCase();
    if (['title', 'name', '标题', '名称'].includes(k)) headerMap.title = i;
    else if (['content', 'prompt', 'body', '正文', '内容'].includes(k)) headerMap.content = i;
    else if (['keywords', 'keyword', 'aliases', '关键词', '别名'].includes(k)) headerMap.keywords = i;
    else if (['tags', 'tag', 'category', '标签', '分类'].includes(k)) headerMap.tags = i;
    else if (['pinned', 'pin', '置顶'].includes(k)) headerMap.pinned = i;
    else if (['insertmode', 'insert_mode', '插入模式'].includes(k)) headerMap.insertMode = i;
  });

  if (headerMap.content === undefined && headerMap.title === undefined) {
    throw new Error('CSV 表头未识别到 title/标题 或 content/正文 列');
  }

  const now = Date.now();
  const entries = [];
  let invalidCount = 0;

  for (let r = 1; r < rows.length; r++) {
    const cols = rows[r];
    const title = headerMap.title !== undefined ? cols[headerMap.title] : '';
    const content = headerMap.content !== undefined ? cols[headerMap.content] : '';
    const keywords = headerMap.keywords !== undefined ? cols[headerMap.keywords] : '';
    const tags = headerMap.tags !== undefined ? cols[headerMap.tags] : '';
    const pinnedRaw = headerMap.pinned !== undefined ? String(cols[headerMap.pinned] || '').trim() : '';
    const insertMode = headerMap.insertMode !== undefined ? String(cols[headerMap.insertMode] || '').trim() : 'default';

    const clean = sanitizePromptItem({
      title,
      content,
      keywords,
      tags,
      pinned: /^(true|1|yes|是)$/i.test(pinnedRaw),
      insertMode
    }, now);
    if (clean && clean.content.trim()) entries.push(clean);
    else invalidCount++;
  }

  return { entries, invalidCount, historyEntries: [], importedSettings: null };
}

export function parseImportPayload(rawText, { format = 'auto', filename = '' } = {}) {
  const resolved = format === 'auto' ? detectImportFormat(rawText, filename) : format;
  if (resolved === 'json') return { format: 'json', ...parseJsonImport(rawText) };
  if (resolved === 'markdown' || resolved === 'md') return { format: 'markdown', ...parseMarkdownImport(rawText) };
  if (resolved === 'csv') return { format: 'csv', ...parseCsvImport(rawText) };
  throw new Error(`不支持的导入格式：${resolved}`);
}

export function previewImport(existingPrompts, rawText, { format = 'auto', filename = '', strategy = 'merge' } = {}) {
  const validStrategy = ['merge', 'overwrite', 'replace'].includes(strategy) ? strategy : 'merge';
  const parsed = parseImportPayload(rawText, { format, filename });
  const existingByTitle = new Map();
  const existingById = new Map();

  for (const item of Array.isArray(existingPrompts) ? existingPrompts : []) {
    existingById.set(item.id, item);
    existingByTitle.set(String(item.title || '').trim().toLowerCase(), item);
  }

  let toAdd = 0;
  let toUpdate = 0;
  let toSkip = 0;
  const conflicts = [];

  if (validStrategy === 'replace') {
    toAdd = parsed.entries.length;
  } else {
    const seenIncoming = new Set();
    for (const item of parsed.entries) {
      const titleKey = item.title.trim().toLowerCase();
      if (seenIncoming.has(titleKey)) {
        toSkip++;
        continue;
      }
      seenIncoming.add(titleKey);
      const match = existingById.get(item.id) || existingByTitle.get(titleKey);
      if (match) {
        conflicts.push(item.title);
        if (validStrategy === 'overwrite') toUpdate++;
        else toSkip++;
      } else {
        toAdd++;
      }
    }
  }

  return {
    format: parsed.format,
    strategy: validStrategy,
    parsedCount: parsed.entries.length,
    invalidCount: parsed.invalidCount,
    toAdd,
    toUpdate,
    toSkip,
    existingCount: (existingPrompts || []).length,
    conflicts: conflicts.slice(0, 20),
    sampleTitles: parsed.entries.slice(0, 8).map(e => e.title),
    hasHistory: parsed.historyEntries.length > 0,
    historyCount: parsed.historyEntries.length,
    hasSettings: Boolean(parsed.importedSettings),
    entries: parsed.entries,
    historyEntries: parsed.historyEntries,
    importedSettings: parsed.importedSettings
  };
}

export function applyImport(store, rawText, {
  format = 'auto',
  filename = '',
  strategy = 'merge',
  importHistory = false,
  importSettings = false
} = {}) {
  const existing = store.getPrompts();
  const preview = previewImport(existing, rawText, { format, filename, strategy });
  let backupPath = null;

  if (preview.strategy === 'replace') {
    const replaced = store.replaceAllPrompts(preview.entries, { backupTag: 'pre-replace' });
    backupPath = replaced.backupPath;
  } else {
    if (preview.strategy === 'overwrite' && preview.toUpdate > 0) {
      backupPath = store.backupPrompts('pre-overwrite');
    }
    const existingByTitle = new Map(existing.map(p => [p.title.trim().toLowerCase(), p]));
    const existingById = new Map(existing.map(p => [p.id, p]));
    const seenTitles = new Set();

    for (const item of preview.entries) {
      const titleKey = item.title.trim().toLowerCase();
      if (seenTitles.has(titleKey)) continue;
      seenTitles.add(titleKey);

      const match = existingById.get(item.id) || existingByTitle.get(titleKey);
      if (match) {
        if (preview.strategy === 'overwrite') {
          store.upsertPrompt({ ...item, id: match.id });
        }
      } else {
        store.upsertPrompt({ ...item, id: undefined });
      }
    }
  }

  let historyAdded = 0;
  if (importHistory && preview.historyEntries.length) {
    historyAdded = store.mergeHistoryItems(preview.historyEntries).added;
  }

  let settingsApplied = false;
  if (importSettings && preview.importedSettings) {
    store.updateSettings(sanitizeSettings(preview.importedSettings, store.getSettings()));
    settingsApplied = true;
  }

  return {
    ok: true,
    format: preview.format,
    strategy: preview.strategy,
    added: preview.toAdd,
    updated: preview.toUpdate,
    skipped: preview.toSkip,
    invalidCount: preview.invalidCount,
    historyAdded,
    settingsApplied,
    backupPath,
    snapshot: store.getSnapshot()
  };
}

function escapeCsvCell(value) {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportData(store, {
  format = 'json',
  includeHistory = true,
  includeSettings = true
} = {}) {
  const snap = store.getSnapshot();
  const stamp = new Date().toISOString().slice(0, 10);

  if (format === 'json') {
    const payload = {
      schemaVersion: SCHEMA_VERSION,
      exportedAt: new Date().toISOString(),
      source: 'agy-iprompt',
      prompts: snap.prompts,
      ...(includeHistory ? { history: snap.history } : {}),
      ...(includeSettings ? { settings: snap.settings } : {})
    };
    return {
      format: 'json',
      filename: `agy-iprompt-backup-${stamp}.json`,
      mimeType: 'application/json;charset=utf-8',
      content: JSON.stringify(payload, null, 2) + '\n'
    };
  }

  if (format === 'markdown' || format === 'md') {
    const blocks = snap.prompts.map(p => {
      const lines = [`## ${p.title}`];
      if (p.keywords.length) lines.push(`> keywords: ${p.keywords.join(', ')}`);
      if (p.tags.length) lines.push(`> tags: ${p.tags.join(', ')}`);
      if (p.pinned) lines.push(`> pinned: true`);
      if (p.insertMode && p.insertMode !== 'default') lines.push(`> insertMode: ${p.insertMode}`);
      lines.push('', p.content);
      return lines.join('\n');
    });
    return {
      format: 'markdown',
      filename: `agy-iprompt-prompts-${stamp}.md`,
      mimeType: 'text/markdown;charset=utf-8',
      content: `# iPrompt Prompt Library\n\n${blocks.join('\n\n---\n\n')}\n`
    };
  }

  if (format === 'csv') {
    const header = ['title', 'keywords', 'tags', 'content', 'pinned', 'insertMode'];
    const rows = [header.join(',')];
    for (const p of snap.prompts) {
      rows.push([
        escapeCsvCell(p.title),
        escapeCsvCell(p.keywords.join('; ')),
        escapeCsvCell(p.tags.join('; ')),
        escapeCsvCell(p.content),
        escapeCsvCell(p.pinned ? 'true' : 'false'),
        escapeCsvCell(p.insertMode || 'default')
      ].join(','));
    }
    return {
      format: 'csv',
      filename: `agy-iprompt-prompts-${stamp}.csv`,
      mimeType: 'text/csv;charset=utf-8',
      content: '\uFEFF' + rows.join('\r\n') + '\r\n'
    };
  }

  throw new Error(`不支持的导出格式：${format}`);
}
