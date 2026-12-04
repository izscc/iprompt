// Antigravity Lexical Composer bridge: reliable read, write (with undo support), project detection & send capture.

const IPROMPT_EXCLUDED_ANCESTOR = [
  '[data-agy-iprompt-root]',
  '[data-agy-powertools-root]',
  '[data-testid="agy-subagent-popover"]',
  '[data-testid="subagent-tab-conversation"]',
  '[data-testid*="search"]',
  '[role="search"]',
  '[role="dialog"]',
  '[aria-modal="true"]'
].join(', ');

const ZERO_WIDTH_RE = /[\u200b\ufeff]/g;

function readEditorText(editor) {
  if (!editor) return '';
  const raw = typeof editor.innerText === 'string' && editor.innerText.length > 0
    ? editor.innerText
    : String(editor.textContent || '');
  return raw.replace(ZERO_WIDTH_RE, '').replace(/\r\n/g, '\n');
}

function isValidComposerEditor(editor) {
  if (!editor || editor.nodeType !== 1) return false;
  if (editor.getAttribute('contenteditable') !== 'true') return false;
  if (editor.closest(IPROMPT_EXCLUDED_ANCESTOR)) return false;
  return Boolean(editor.closest('.surface-composer-card'));
}

function findComposerPairs() {
  const results = [];
  const cards = document.querySelectorAll('.surface-composer-card');
  for (const card of cards) {
    if (card.closest(IPROMPT_EXCLUDED_ANCESTOR)) continue;
    const editor =
      card.querySelector('[data-lexical-editor="true"][contenteditable="true"]') ||
      card.querySelector('[contenteditable="true"][role="textbox"]') ||
      card.querySelector('[contenteditable="true"]');
    if (!isValidComposerEditor(editor)) continue;
    results.push({ card, editor });
  }
  return results;
}

function extractProjectNameFromTitle(rawTitle) {
  const clean = String(rawTitle || '')
    .trim()
    .replace(/^\(\d+\)\s*/, '')
    .replace(/\s*-\s*Antigravity(?:\s*(?:\([^)]+\)|\[[^\]]+\]))?$/i, '')
    .trim();
  if (!clean || /^Antigravity$/i.test(clean)) return '';
  const parts = clean.split(/\s+-\s+/).map(s => s.trim()).filter(Boolean);
  const candidate = parts.length > 1 ? parts[parts.length - 1] : clean;
  return candidate.slice(0, 80);
}

function detectCurrentProject(card) {
  // 1. New conversation page: top header project selector inside or just above .surface-composer-card
  if (card) {
    const headerRow = findInlineComposerHeader(card, card.querySelector('[data-lexical-editor="true"], [contenteditable="true"]'));
    if (headerRow) {
      const btns = [...headerRow.querySelectorAll('button:not([data-agy-iprompt-root] *)')];
      // Prefer the last folder/project selector button (e.g. skip host toggle like "本机" / "Local")
      for (let i = btns.length - 1; i >= 0; i--) {
        const label = (btns[i]?.textContent || '').trim();
        if (label && label.length <= 80 && !/^(本机|Local)$/i.test(label)) return label;
      }
    }
  }
  // 2. Active conversation window title ("Conversation Title - Project - Antigravity")
  return extractProjectNameFromTitle(document.title);
}

function findDirectChildContaining(parent, node) {
  let cur = node;
  while (cur && cur.parentElement && cur.parentElement !== parent) {
    cur = cur.parentElement;
  }
  return cur && cur.parentElement === parent ? cur : null;
}

function findInlineComposerHeader(card, editor) {
  if (!card || !editor) return null;
  const editorBlock = findDirectChildContaining(card, editor);
  if (!editorBlock) return null;

  let sib = editorBlock.previousElementSibling;
  while (sib) {
    if (!sib.hasAttribute('data-agy-iprompt-root') && !sib.hasAttribute('data-agy-powertools-root')) {
      const hasTrigger = Boolean(sib.querySelector('button, [role="combobox"], [role="button"]'));
      const hasModelTrigger = Boolean(sib.querySelector('[data-testid="model-selector-trigger"]'));
      const rect = sib.getBoundingClientRect();
      if (hasTrigger && !hasModelTrigger && rect.height >= 20 && rect.height <= 60) {
        return sib;
      }
    }
    sib = sib.previousElementSibling;
  }
  return null;
}

function selectAllInEditor(editor) {
  editor.focus();
  const sel = window.getSelection();
  if (!sel) return;
  const range = document.createRange();
  range.selectNodeContents(editor);
  sel.removeAllRanges();
  sel.addRange(range);
}

function moveCaretToEnd(editor) {
  try {
    editor.focus();
    const sel = window.getSelection();
    if (!sel) return;
    const range = document.createRange();
    range.selectNodeContents(editor);
    range.collapse(false);
    sel.removeAllRanges();
    sel.addRange(range);
  } catch {}
}

function writeEditorText(editor, text, { append = false } = {}) {
  if (!editor || !editor.isConnected) return { ok: false, previousText: '' };
  const previousText = readEditorText(editor);
  const nextText = append && previousText.trim()
    ? previousText.replace(/\s+$/, '') + '\n' + String(text || '')
    : String(text || '');

  const normalizedTarget = nextText.replace(/\r\n/g, '\n');

  // Tier 1: Lexical native update API (preserves React state + native Undo history)
  const le = editor.__lexicalEditor;
  if (le && typeof le.update === 'function') {
    try {
      editor.focus();
      le.update(() => {
        const root = le.getEditorState?.()?._nodeMap?.get?.('root');
        if (!root) return;
        let sel = null;
        if (typeof root.select === 'function') {
          const size = typeof root.getChildrenSize === 'function' ? root.getChildrenSize() : undefined;
          sel = root.select(0, size);
        }
        if (sel && typeof sel.insertRawText === 'function') {
          sel.insertRawText(normalizedTarget);
          return;
        }
        if (typeof root.clear === 'function') root.clear();
        const endSel = root.selectEnd?.();
        if (endSel && typeof endSel.insertRawText === 'function') {
          endSel.insertRawText(normalizedTarget);
        } else if (endSel && typeof endSel.insertText === 'function') {
          endSel.insertText(normalizedTarget);
        }
      }, { discrete: true });

      const afterTier1 = readEditorText(editor).trim();
      if (afterTier1 === normalizedTarget.trim() || (!normalizedTarget.trim() && !afterTier1)) {
        moveCaretToEnd(editor);
        return { ok: true, previousText, nextText: normalizedTarget };
      }
    } catch {}
  }

  // Tier 2: Synthetic ClipboardEvent paste (Lexical natively parses multi-line plain text + undo)
  try {
    selectAllInEditor(editor);
    const dt = new DataTransfer();
    dt.setData('text/plain', normalizedTarget);
    const pasteEvt = new ClipboardEvent('paste', {
      bubbles: true,
      cancelable: true,
      clipboardData: dt
    });
    editor.dispatchEvent(pasteEvt);
    const afterTier2 = readEditorText(editor).trim();
    if (afterTier2 === normalizedTarget.trim() || (!normalizedTarget.trim() && !afterTier2)) {
      moveCaretToEnd(editor);
      return { ok: true, previousText, nextText: normalizedTarget };
    }
  } catch {}

  // Tier 3: execCommand fallback
  try {
    selectAllInEditor(editor);
    document.execCommand('insertText', false, normalizedTarget);
    moveCaretToEnd(editor);
    return { ok: true, previousText, nextText: normalizedTarget };
  } catch {}

  return { ok: false, previousText, nextText: normalizedTarget };
}

function isLikelySendButton(btn, card) {
  if (!btn || btn.disabled) return false;
  if (btn.closest('[data-agy-iprompt-root], [data-agy-powertools-root]')) return false;
  const testId = (btn.getAttribute('data-testid') || '').toLowerCase();
  const aria = (btn.getAttribute('aria-label') || '').toLowerCase();
  const title = (btn.getAttribute('title') || '').toLowerCase();
  if (/(send|submit|发送|提交)/.test(testId + ' ' + aria + ' ' + title)) return true;
  if (btn.getAttribute('type') === 'submit') return true;
  // Heuristic: bottom-right circular primary button inside composer card
  const cardRect = card.getBoundingClientRect();
  const btnRect = btn.getBoundingClientRect();
  if (
    btnRect.width >= 24 && btnRect.width <= 44 &&
    btnRect.height >= 24 && btnRect.height <= 44 &&
    btnRect.right >= cardRect.right - 36 &&
    btnRect.bottom >= cardRect.bottom - 36 &&
    btn.querySelector('svg')
  ) {
    return true;
  }
  return false;
}
