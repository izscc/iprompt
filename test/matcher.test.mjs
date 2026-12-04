import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPinyinIndex } from '../lib/pinyin-table.mjs';
import { matchPrompts, preparePromptIndex } from '../lib/matcher.mjs';

const samplePrompts = [
  {
    id: 'p1',
    title: '代码审查与风险排查',
    keywords: ['review', 'cr', '代码审查'],
    tags: ['研发', '质量'],
    content: '重点检查空值边界、并发与性能隐患。',
    pinned: true,
    useCount: 10,
    lastUsedAt: Date.now() - 60_000
  },
  {
    id: 'p2',
    title: '代码重构与可读性优化',
    keywords: ['refactor', '重构'],
    tags: ['研发'],
    content: '在不改变外部行为的前提下消除重复逻辑。',
    pinned: false,
    useCount: 2,
    lastUsedAt: Date.now() - 86_400_000 * 3
  },
  {
    id: 'p3',
    title: '技术文档中译英润色',
    keywords: ['translate', '翻译', 'en'],
    tags: ['写作', '翻译'],
    content: '翻译为地道简洁的技术英文，保留代码标识符。',
    pinned: false,
    useCount: 25,
    lastUsedAt: Date.now() - 120_000
  },
  {
    id: 'p4',
    title: 'PostgreSQL 慢查询优化',
    keywords: ['sql', '索引'],
    tags: ['数据库'],
    content: '分析 EXPLAIN ANALYZE 执行计划并给出组合索引建议。',
    pinned: false,
    useCount: 0,
    lastUsedAt: 0
  }
];

test('buildPinyinIndex supports full pinyin, initials, and polyphones', () => {
  const py1 = buildPinyinIndex('代码审查');
  assert.ok(py1.fullVariants.includes('daimashencha'));
  assert.ok(py1.initialVariants.includes('dmsc'));

  const py2 = buildPinyinIndex('重构优化');
  assert.ok(py2.fullVariants.includes('chonggouyouhua'));
  assert.ok(py2.fullVariants.includes('zhonggouyouhua'));
  assert.ok(py2.initialVariants.includes('cgyh'));
  assert.ok(py2.initialVariants.includes('zgyh'));
});

test('matchPrompts ranks exact keyword hits above body hits and supports Chinese pinyin', () => {
  const indexed = samplePrompts.map(p => preparePromptIndex(p, { enablePinyin: true }));

  const exactKw = matchPrompts(indexed, 'review');
  assert.equal(exactKw[0].prompt.id, 'p1');
  assert.ok(exactKw[0].reasons.includes('关键词精准'));

  const pyInitial = matchPrompts(indexed, 'dmsc');
  assert.equal(pyInitial[0].prompt.id, 'p1');

  const pyPoly = matchPrompts(indexed, 'chonggou');
  assert.equal(pyPoly[0].prompt.id, 'p2');

  const bodyHit = matchPrompts(indexed, 'explain');
  assert.equal(bodyHit.length, 1);
  assert.equal(bodyHit[0].prompt.id, 'p4');
  assert.equal(bodyHit[0].hitField, 'content');
  assert.ok(bodyHit[0].snippet.toLowerCase().includes('explain'));
});

test('matchPrompts respects empty-input pinned toggle and multi-token AND boost', () => {
  const indexed = samplePrompts.map(p => preparePromptIndex(p, { enablePinyin: true }));

  assert.deepEqual(matchPrompts(indexed, '', { showPinnedWhenEmpty: false }), []);

  const emptyTop = matchPrompts(indexed, '   ', { showPinnedWhenEmpty: true });
  assert.equal(emptyTop.length, 3);
  assert.equal(emptyTop[0].prompt.id, 'p1'); // pinned comes first
  assert.equal(emptyTop[1].prompt.id, 'p3'); // highest useCount comes second

  const multi = matchPrompts(indexed, '代码 重构');
  assert.equal(multi[0].prompt.id, 'p2');
});
