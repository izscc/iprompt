import { buildPinyinIndex } from './pinyin-table.mjs';

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
const ASCII_ALPHA_RE = /^[a-z0-9]+$/;

function normalizeText(value) {
  return String(value || '').trim().toLowerCase();
}

export function preparePromptIndex(prompt, { enablePinyin = true } = {}) {
  const title = String(prompt?.title || '');
  const content = String(prompt?.content || '');
  const keywords = Array.isArray(prompt?.keywords) ? prompt.keywords.map(k => String(k || '').trim()).filter(Boolean) : [];
  const tags = Array.isArray(prompt?.tags) ? prompt.tags.map(t => String(t || '').trim()).filter(Boolean) : [];

  const titleLower = title.toLowerCase();
  const contentLower = content.toLowerCase();
  const keywordsLower = keywords.map(k => k.toLowerCase());
  const tagsLower = tags.map(t => t.toLowerCase());

  const titlePy = enablePinyin ? buildPinyinIndex(title) : { fullVariants: [], initialVariants: [] };
  const kwPy = enablePinyin
    ? keywords.map(k => buildPinyinIndex(k))
    : [];

  return {
    prompt,
    title,
    content,
    keywords,
    tags,
    titleLower,
    contentLower,
    keywordsLower,
    tagsLower,
    titleFullPy: titlePy.fullVariants,
    titleInitPy: titlePy.initialVariants,
    kwFullPy: kwPy.flatMap(p => p.fullVariants),
    kwInitPy: kwPy.flatMap(p => p.initialVariants)
  };
}

function extractBodySnippet(content, token, windowSize = 36) {
  const clean = String(content || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const idx = clean.toLowerCase().indexOf(token);
  if (idx < 0) return clean.slice(0, windowSize);
  const start = Math.max(0, idx - 10);
  const end = Math.min(clean.length, idx + token.length + (windowSize - 10));
  const prefix = start > 0 ? '…' : '';
  const suffix = end < clean.length ? '…' : '';
  return prefix + clean.slice(start, end) + suffix;
}

function scoreSingleToken(idx, tok, enablePinyin) {
  let score = 0;
  let reason = '';
  let field = '';
  let snippet = '';

  if (idx.keywordsLower.some(k => k === tok)) {
    score = 120; reason = '关键词精准'; field = 'keyword';
  } else if (idx.keywordsLower.some(k => k.startsWith(tok))) {
    score = 95; reason = '关键词前缀'; field = 'keyword';
  } else if (idx.titleLower.startsWith(tok)) {
    score = 95; reason = '标题前缀'; field = 'title';
  } else if (idx.titleLower.includes(tok)) {
    score = 85; reason = '标题命中'; field = 'title';
  } else if (idx.keywordsLower.some(k => k.includes(tok))) {
    score = 75; reason = '关键词命中'; field = 'keyword';
  } else if (enablePinyin && ASCII_ALPHA_RE.test(tok) && tok.length >= 2) {
    const pyPrefix =
      idx.kwInitPy.some(p => p.startsWith(tok)) ||
      idx.kwFullPy.some(p => p.startsWith(tok)) ||
      idx.titleInitPy.some(p => p.startsWith(tok)) ||
      idx.titleFullPy.some(p => p.startsWith(tok));
    const pyContains = !pyPrefix && (
      idx.kwInitPy.some(p => p.includes(tok)) ||
      idx.kwFullPy.some(p => p.includes(tok)) ||
      idx.titleInitPy.some(p => p.includes(tok)) ||
      idx.titleFullPy.some(p => p.includes(tok))
    );
    if (pyPrefix) {
      score = 72; reason = '拼音前缀'; field = 'pinyin';
    } else if (pyContains) {
      score = 65; reason = '拼音命中'; field = 'pinyin';
    }
  }

  if (score === 0) {
    if (idx.tagsLower.some(t => t === tok)) {
      score = 65; reason = '标签精准'; field = 'tag';
    } else if (idx.tagsLower.some(t => t.includes(tok))) {
      score = 55; reason = '标签命中'; field = 'tag';
    } else if (idx.contentLower.includes(tok)) {
      score = 35; reason = '正文命中'; field = 'content';
      snippet = extractBodySnippet(idx.content, tok);
    }
  }

  return { score, reason, field, snippet };
}

export function scoreIndexedPrompt(idx, tokens, { enablePinyin = true, now = Date.now() } = {}) {
  if (!tokens.length) return null;

  let baseScore = 0;
  let hitCount = 0;
  const reasons = [];
  const matchedTokens = [];
  let primaryField = '';
  let bestTokenScore = 0;
  let bodySnippet = '';

  for (const tok of tokens) {
    const hit = scoreSingleToken(idx, tok, enablePinyin);
    if (hit.score > 0) {
      hitCount++;
      baseScore += hit.score;
      matchedTokens.push(tok);
      if (hit.reason && !reasons.includes(hit.reason)) reasons.push(hit.reason);
      if (hit.score > bestTokenScore) {
        bestTokenScore = hit.score;
        primaryField = hit.field;
      }
      if (!bodySnippet && hit.snippet) bodySnippet = hit.snippet;
    }
  }

  if (hitCount === 0) return null;

  // Multi-token query: reward full AND match, penalize partial hits cleanly.
  if (tokens.length > 1) {
    if (hitCount === tokens.length) {
      baseScore *= 1.35;
    } else {
      const ratio = hitCount / tokens.length;
      if (ratio < 0.5) return null;
      baseScore *= ratio * 0.72;
    }
  }

  const p = idx.prompt;
  const useCount = Number.isFinite(Number(p.useCount)) && Number(p.useCount) > 0 ? Number(p.useCount) : 0;
  const freqBoost = Math.min(25, Math.log2(useCount + 1) * 6);

  let recencyBoost = 0;
  const lastUsedAt = Number(p.lastUsedAt || 0);
  if (lastUsedAt > 0 && now >= lastUsedAt) {
    const age = now - lastUsedAt;
    if (age < SEVEN_DAYS_MS) {
      recencyBoost = 12 * (1 - age / SEVEN_DAYS_MS);
    }
  }

  const pinnedBoost = p.pinned ? 8 : 0;
  const finalScore = Number((baseScore + freqBoost + recencyBoost + pinnedBoost).toFixed(2));

  return {
    prompt: p,
    score: finalScore,
    reasons,
    matchedTokens,
    hitField: primaryField,
    snippet: primaryField === 'content' ? bodySnippet : ''
  };
}

export function matchPrompts(promptsOrIndexed, rawQuery, options = {}) {
  const {
    enablePinyin = true,
    minTriggerChars = 1,
    showPinnedWhenEmpty = false,
    now = Date.now(),
    limit = 50
  } = options;

  const list = Array.isArray(promptsOrIndexed) ? promptsOrIndexed : [];
  if (!list.length) return [];

  const isPreIndexed = Boolean(list[0] && list[0].prompt && Array.isArray(list[0].keywordsLower));
  const indexed = isPreIndexed ? list : list.map(p => preparePromptIndex(p, { enablePinyin }));

  const q = normalizeText(rawQuery);
  if (!q) {
    if (!showPinnedWhenEmpty) return [];
    return [...indexed]
      .sort((a, b) => {
        const pa = a.prompt;
        const pb = b.prompt;
        return (
          (pb.pinned ? 1 : 0) - (pa.pinned ? 1 : 0) ||
          (Number(pb.useCount) || 0) - (Number(pa.useCount) || 0) ||
          (Number(pb.lastUsedAt) || 0) - (Number(pa.lastUsedAt) || 0)
        );
      })
      .slice(0, 3)
      .map(idx => ({
        prompt: idx.prompt,
        score: idx.prompt.pinned ? 100 : 80,
        reasons: [idx.prompt.pinned ? '置顶推荐' : '高频推荐'],
        matchedTokens: [],
        hitField: 'empty-recommend',
        snippet: ''
      }));
  }

  if (q.length < Math.max(1, Number(minTriggerChars) || 1)) return [];

  const tokens = [...new Set(q.split(/\s+/).filter(Boolean))].slice(0, 8);
  const scored = [];
  for (const idx of indexed) {
    const hit = scoreIndexedPrompt(idx, tokens, { enablePinyin, now });
    if (hit) scored.push(hit);
  }

  scored.sort((a, b) =>
    b.score - a.score ||
    (b.prompt.pinned ? 1 : 0) - (a.prompt.pinned ? 1 : 0) ||
    (Number(b.prompt.useCount) || 0) - (Number(a.prompt.useCount) || 0) ||
    String(a.prompt.title || '').localeCompare(String(b.prompt.title || ''), 'zh-CN')
  );

  return scored.slice(0, limit);
}
