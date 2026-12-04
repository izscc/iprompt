import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { atomicWriteJson, createFileBackup } from './atomic-fs.mjs';

export const SCHEMA_VERSION = 1;

export const DEFAULT_SETTINGS = Object.freeze({
  enabled: true,
  showPinnedWhenEmpty: false,
  shortcutModifier: 'Alt', // 'Alt' | 'Ctrl' | 'Off'
  enablePinyin: true,
  minTriggerChars: 1,
  debounceMs: 80,
  maxUnpinnedHistory: 100,
  defaultInsertMode: 'replace' // 'replace' | 'append'
});

export function createStarterPrompts(now = Date.now()) {
  return [
    {
      id: 'prm_starter_review',
      title: '代码审查与风险排查',
      keywords: ['review', 'cr', '代码审查', '排查'],
      tags: ['研发', '代码质量'],
      content: '请作为资深工程师审查以下代码，重点关注：\n1. 边界条件与空值隐患\n2. 并发与性能瓶颈\n3. 安全风险与可维护性\n请按严重程度分级列出问题，并给出最小改动建议。',
      pinned: true,
      insertMode: 'default',
      useCount: 0,
      lastUsedAt: 0,
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'prm_starter_debug',
      title: '定位报错根因并给最小改动',
      keywords: ['debug', '报错', '根因', '排障', '代码'],
      tags: ['研发', '排障'],
      content: '请结合以下报错信息与上下文定位真正根因，不要直接猜症状；先列出最可能的 2 个假设与验证命令，验证后再给最小化修复方案。',
      pinned: true,
      insertMode: 'default',
      useCount: 0,
      lastUsedAt: 0,
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'prm_starter_translate',
      title: '技术文档中译英润色',
      keywords: ['translate', '翻译', '润色', 'en'],
      tags: ['写作', '翻译'],
      content: '请将以下中文技术说明翻译为地道、简洁的英文技术文档，保留所有命令、路径、代码标识符与配置键名原样不翻译：',
      pinned: true,
      insertMode: 'default',
      useCount: 0,
      lastUsedAt: 0,
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'prm_starter_weekly',
      title: '周报提炼与亮点总结',
      keywords: ['周报', '总结', 'weekly'],
      tags: ['办公'],
      content: '请将以下零散工作记录整理为结构化周报，按「本周核心产出 / 风险与阻塞 / 下周计划」三部分输出，突出量化结果并去掉流水账：',
      pinned: false,
      insertMode: 'default',
      useCount: 0,
      lastUsedAt: 0,
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'prm_starter_arch',
      title: '架构方案利弊权衡对比',
      keywords: ['架构', '对比', '方案', '选型'],
      tags: ['架构', '研发'],
      content: '请对以下备选技术方案做横向对比（维度：开发成本、长期维护性、性能边界、兼容性风险），最后给出明确推荐结论与落地步骤：',
      pinned: false,
      insertMode: 'default',
      useCount: 0,
      lastUsedAt: 0,
      createdAt: now,
      updatedAt: now
    }
  ];
}

export function sanitizeStringList(input, { maxItems = 30, maxLen = 40 } = {}) {
  let list = [];
  if (Array.isArray(input)) {
    list = input;
  } else if (typeof input === 'string') {
    list = input.split(/[,，;；\n]+/);
  }
  const seen = new Set();
  const out = [];
  for (const raw of list) {
    const val = String(raw ?? '').trim().slice(0, maxLen);
    if (!val) continue;
    const key = val.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(val);
    if (out.length >= maxItems) break;
  }
  return out;
}

export function sanitizePromptItem(raw, now = Date.now()) {
  if (!raw || typeof raw !== 'object') return null;
  const content = String(raw.content ?? '').replace(/\r\n/g, '\n');
  const title = String(raw.title ?? '').trim() || content.trim().split('\n')[0]?.slice(0, 28) || '未命名 Prompt';
  if (!content.trim() && !String(raw.title ?? '').trim()) return null;

  const insertMode = ['default', 'replace', 'append'].includes(raw.insertMode) ? raw.insertMode : 'default';
  return {
    id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim().slice(0, 80) : `prm_${randomUUID().slice(0, 12)}`,
    title: title.slice(0, 120),
    keywords: sanitizeStringList(raw.keywords, { maxItems: 30, maxLen: 48 }),
    tags: sanitizeStringList(raw.tags, { maxItems: 20, maxLen: 32 }),
    content: content.slice(0, 50000),
    pinned: Boolean(raw.pinned),
    insertMode,
    useCount: Number.isFinite(Number(raw.useCount)) && Number(raw.useCount) >= 0 ? Math.floor(Number(raw.useCount)) : 0,
    lastUsedAt: Number.isFinite(Number(raw.lastUsedAt)) && Number(raw.lastUsedAt) >= 0 ? Math.floor(Number(raw.lastUsedAt)) : 0,
    createdAt: Number.isFinite(Number(raw.createdAt)) && Number(raw.createdAt) > 0 ? Math.floor(Number(raw.createdAt)) : now,
    updatedAt: Number.isFinite(Number(raw.updatedAt)) && Number(raw.updatedAt) > 0 ? Math.floor(Number(raw.updatedAt)) : now
  };
}

export function sanitizeHistoryItem(raw, now = Date.now()) {
  if (!raw || typeof raw !== 'object') return null;
  const content = String(raw.content ?? '').replace(/\r\n/g, '\n').trim();
  if (!content) return null;
  return {
    id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim().slice(0, 80) : `his_${randomUUID().slice(0, 12)}`,
    content: content.slice(0, 50000),
    project: String(raw.project ?? '').trim().slice(0, 120),
    pinned: Boolean(raw.pinned),
    pinnedAt: raw.pinned
      ? (Number.isFinite(Number(raw.pinnedAt)) && Number(raw.pinnedAt) > 0 ? Math.floor(Number(raw.pinnedAt)) : now)
      : 0,
    useCount: Number.isFinite(Number(raw.useCount)) && Number(raw.useCount) >= 1 ? Math.floor(Number(raw.useCount)) : 1,
    createdAt: Number.isFinite(Number(raw.createdAt)) && Number(raw.createdAt) > 0 ? Math.floor(Number(raw.createdAt)) : now,
    lastSentAt: Number.isFinite(Number(raw.lastSentAt)) && Number(raw.lastSentAt) > 0 ? Math.floor(Number(raw.lastSentAt)) : now
  };
}

export function sanitizeSettings(patch, base = DEFAULT_SETTINGS) {
  const src = patch && typeof patch === 'object' && !Array.isArray(patch) ? patch : {};
  const merged = { ...DEFAULT_SETTINGS, ...base };

  if (typeof src.enabled === 'boolean') merged.enabled = src.enabled;
  if (typeof src.showPinnedWhenEmpty === 'boolean') merged.showPinnedWhenEmpty = src.showPinnedWhenEmpty;
  if (['Alt', 'Ctrl', 'Off'].includes(src.shortcutModifier)) merged.shortcutModifier = src.shortcutModifier;
  if (typeof src.enablePinyin === 'boolean') merged.enablePinyin = src.enablePinyin;
  if (Number.isFinite(Number(src.minTriggerChars))) {
    merged.minTriggerChars = Math.max(1, Math.min(5, Math.floor(Number(src.minTriggerChars))));
  }
  if (Number.isFinite(Number(src.debounceMs))) {
    merged.debounceMs = Math.max(0, Math.min(500, Math.floor(Number(src.debounceMs))));
  }
  if (Number.isFinite(Number(src.maxUnpinnedHistory))) {
    merged.maxUnpinnedHistory = Math.max(10, Math.min(1000, Math.floor(Number(src.maxUnpinnedHistory))));
  }
  if (['replace', 'append'].includes(src.defaultInsertMode)) merged.defaultInsertMode = src.defaultInsertMode;

  return merged;
}

function readJsonSafe(filePath) {
  if (!existsSync(filePath)) return null;
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

export function createIPromptStore(dataDir, { seedStarters = true } = {}) {
  mkdirSync(dataDir, { recursive: true });
  const promptsPath = join(dataDir, 'prompts.json');
  const historyPath = join(dataDir, 'history.json');
  const settingsPath = join(dataDir, 'settings.json');
  const backupDir = join(dataDir, 'backups');

  let settings = sanitizeSettings(readJsonSafe(settingsPath), DEFAULT_SETTINGS);
  if (!existsSync(settingsPath)) {
    atomicWriteJson(settingsPath, settings);
  }

  let prompts = [];
  const rawPrompts = readJsonSafe(promptsPath);
  if (rawPrompts && Array.isArray(rawPrompts.items)) {
    prompts = rawPrompts.items.map(item => sanitizePromptItem(item)).filter(Boolean);
  } else if (Array.isArray(rawPrompts)) {
    prompts = rawPrompts.map(item => sanitizePromptItem(item)).filter(Boolean);
  } else if (!existsSync(promptsPath) && seedStarters) {
    prompts = createStarterPrompts();
    atomicWriteJson(promptsPath, { schemaVersion: SCHEMA_VERSION, updatedAt: Date.now(), items: prompts });
  } else if (!existsSync(promptsPath)) {
    atomicWriteJson(promptsPath, { schemaVersion: SCHEMA_VERSION, updatedAt: Date.now(), items: [] });
  }

  let history = [];
  const rawHistory = readJsonSafe(historyPath);
  if (rawHistory && Array.isArray(rawHistory.items)) {
    history = rawHistory.items.map(item => sanitizeHistoryItem(item)).filter(Boolean);
  } else if (!existsSync(historyPath)) {
    atomicWriteJson(historyPath, { schemaVersion: SCHEMA_VERSION, updatedAt: Date.now(), items: [] });
  }

  let revision = 1;

  function persistPrompts() {
    revision++;
    atomicWriteJson(promptsPath, { schemaVersion: SCHEMA_VERSION, updatedAt: Date.now(), items: prompts });
  }

  function persistHistory() {
    revision++;
    atomicWriteJson(historyPath, { schemaVersion: SCHEMA_VERSION, updatedAt: Date.now(), items: history });
  }

  function persistSettings() {
    revision++;
    atomicWriteJson(settingsPath, settings);
  }

  function trimUnpinnedHistory() {
    const cap = settings.maxUnpinnedHistory;
    const pinned = history
      .filter(h => h.pinned)
      .sort((a, b) => (b.pinnedAt || b.lastSentAt) - (a.pinnedAt || a.lastSentAt));
    const unpinned = history
      .filter(h => !h.pinned)
      .sort((a, b) => b.lastSentAt - a.lastSentAt)
      .slice(0, cap);
    history = [...pinned, ...unpinned];
  }

  return {
    paths: { dataDir, promptsPath, historyPath, settingsPath, backupDir },

    getSnapshot() {
      return {
        revision,
        prompts: prompts.map(p => ({ ...p, keywords: [...p.keywords], tags: [...p.tags] })),
        history: history.map(h => ({ ...h })),
        settings: { ...settings }
      };
    },

    getPrompts() {
      return prompts.map(p => ({ ...p, keywords: [...p.keywords], tags: [...p.tags] }));
    },

    getHistory() {
      return history.map(h => ({ ...h }));
    },

    getSettings() {
      return { ...settings };
    },

    updateSettings(patch) {
      const prevMax = settings.maxUnpinnedHistory;
      settings = sanitizeSettings(patch, settings);
      persistSettings();
      if (settings.maxUnpinnedHistory < prevMax) {
        trimUnpinnedHistory();
        persistHistory();
      }
      return { ...settings };
    },

    upsertPrompt(input) {
      const now = Date.now();
      const idx = input?.id ? prompts.findIndex(p => p.id === input.id) : -1;
      if (idx >= 0) {
        const existing = prompts[idx];
        const next = sanitizePromptItem({
          ...existing,
          ...input,
          id: existing.id,
          createdAt: existing.createdAt,
          useCount: existing.useCount,
          lastUsedAt: existing.lastUsedAt,
          updatedAt: now
        }, now);
        if (!next) throw new Error('Prompt 内容无效');
        prompts[idx] = next;
        persistPrompts();
        return { ...next };
      }
      const created = sanitizePromptItem({ ...input, createdAt: now, updatedAt: now }, now);
      if (!created) throw new Error('Prompt 内容无效');
      prompts.unshift(created);
      persistPrompts();
      return { ...created };
    },

    deletePrompt(id) {
      const idx = prompts.findIndex(p => p.id === id);
      if (idx < 0) return false;
      prompts.splice(idx, 1);
      persistPrompts();
      return true;
    },

    recordPromptUse(id) {
      const item = prompts.find(p => p.id === id);
      if (!item) return null;
      item.useCount = (Number(item.useCount) || 0) + 1;
      item.lastUsedAt = Date.now();
      persistPrompts();
      return { ...item };
    },

    replaceAllPrompts(nextItems, { backupTag = 'replace' } = {}) {
      const backupPath = backupTag ? createFileBackup(promptsPath, backupDir, backupTag) : null;
      const now = Date.now();
      prompts = (Array.isArray(nextItems) ? nextItems : [])
        .map(item => sanitizePromptItem(item, now))
        .filter(Boolean);
      persistPrompts();
      return { count: prompts.length, backupPath };
    },

    backupPrompts(tag = 'manual') {
      return createFileBackup(promptsPath, backupDir, tag);
    },

    recordHistory({ content, project = '' } = {}) {
      const clean = String(content ?? '').replace(/\r\n/g, '\n').trim();
      if (!clean) return null;
      const now = Date.now();
      const existing = history.find(h => h.content === clean);
      if (existing) {
        existing.lastSentAt = now;
        existing.useCount = (Number(existing.useCount) || 1) + 1;
        if (project) existing.project = String(project).trim().slice(0, 120);
        trimUnpinnedHistory();
        persistHistory();
        return { ...existing };
      }
      const created = sanitizeHistoryItem({
        content: clean,
        project,
        pinned: false,
        useCount: 1,
        createdAt: now,
        lastSentAt: now
      }, now);
      if (!created) return null;
      history.unshift(created);
      trimUnpinnedHistory();
      persistHistory();
      return { ...created };
    },

    togglePinHistory(id) {
      const item = history.find(h => h.id === id);
      if (!item) return null;
      item.pinned = !item.pinned;
      item.pinnedAt = item.pinned ? Date.now() : 0;
      trimUnpinnedHistory();
      persistHistory();
      return { ...item };
    },

    deleteHistory(id) {
      const idx = history.findIndex(h => h.id === id);
      if (idx < 0) return false;
      history.splice(idx, 1);
      persistHistory();
      return true;
    },

    clearUnpinnedHistory() {
      const before = history.length;
      history = history.filter(h => h.pinned);
      const removed = before - history.length;
      if (removed > 0) persistHistory();
      return { removed, remaining: history.length };
    },

    mergeHistoryItems(items) {
      const now = Date.now();
      let added = 0;
      for (const raw of Array.isArray(items) ? items : []) {
        const clean = sanitizeHistoryItem(raw, now);
        if (!clean) continue;
        const existing = history.find(h => h.content === clean.content);
        if (existing) {
          if (clean.pinned && !existing.pinned) {
            existing.pinned = true;
            existing.pinnedAt = clean.pinnedAt || now;
          }
          continue;
        }
        history.push(clean);
        added++;
      }
      if (added > 0) {
        trimUnpinnedHistory();
        persistHistory();
      }
      return { added };
    },

    promoteHistoryToPrompt(historyId, overrides = {}) {
      const item = history.find(h => h.id === historyId);
      if (!item) return null;
      const firstLine = item.content.split('\n')[0].trim();
      const title = overrides.title || (firstLine.length > 22 ? `${firstLine.slice(0, 22)}…` : firstLine);
      return this.upsertPrompt({
        title,
        keywords: overrides.keywords || [],
        tags: overrides.tags || ['来自历史'],
        content: item.content,
        pinned: Boolean(overrides.pinned),
        insertMode: overrides.insertMode || 'default'
      });
    }
  };
}
