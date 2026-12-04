// Composer 3-slot dynamic prompt preview bar, Hover full preview, +N pagination/popover, and Input History popover.

const SVG_HISTORY = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/></svg>';
const SVG_SETTINGS = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09c-.66 0-1.25.4-1.51 1z"/></svg>';

function ipEscapeHtml(str) {
  return String(str ?? '').replace(/[&<>"']/g, m => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[m]));
}

function ipHighlight(text, tokens) {
  let html = ipEscapeHtml(text);
  const valid = (Array.isArray(tokens) ? tokens : [])
    .map(t => String(t || '').trim())
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
  for (const tok of valid) {
    const escaped = tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    html = html.replace(new RegExp(`(${escaped})`, 'gi'), '<span class="agy-iprompt-mark">$1</span>');
  }
  return html;
}

function ipFormatRelTime(ts) {
  const num = Number(ts || 0);
  if (!num) return '';
  const sec = Math.max(1, Math.floor((Date.now() - num) / 1000));
  if (sec < 60) return '刚刚';
  if (sec < 3600) return `${Math.floor(sec / 60)} 分钟前`;
  if (sec < 86400) return `${Math.floor(sec / 3600)} 小时前`;
  return `${Math.floor(sec / 86400)} 天前`;
}

function positionPopoverAbove(popEl, anchorEl, { align = 'left', offsetY = 8 } = {}) {
  const rect = anchorEl.getBoundingClientRect();
  popEl.style.visibility = 'hidden';
  popEl.style.left = '0px';
  popEl.style.top = '0px';
  const popRect = popEl.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  let left = align === 'right' ? rect.right - popRect.width : rect.left;
  left = Math.max(12, Math.min(left, vw - popRect.width - 12));

  let top = rect.top - popRect.height - offsetY;
  if (top < 12) {
    top = Math.min(vh - popRect.height - 12, rect.bottom + offsetY);
  }

  popEl.style.left = `${Math.round(left)}px`;
  popEl.style.top = `${Math.round(top)}px`;
  popEl.style.visibility = 'visible';
}

function createComposerBarManager(ctx) {
  const mounted = new Map(); // card -> instance
  let hoverEl = null;
  let hoverTimer = null;
  let activePopover = null; // { kind: 'history' | 'more', el, anchorEl, card, editor }
  let undoToastEl = null;
  let undoTimer = null;
  let lastUndoRecord = null;
  let historyFilter = 'all'; // 'all' | 'pinned' | 'project'
  let historySearch = '';
  let lastFocusedCard = null;

  function hideHover() {
    clearTimeout(hoverTimer);
    hoverTimer = null;
    if (hoverEl) {
      hoverEl.remove();
      hoverEl = null;
    }
  }

  function closePopover() {
    if (!activePopover) return;
    activePopover.anchorEl?.removeAttribute?.('data-active');
    activePopover.el.remove();
    activePopover = null;
  }

  function hideUndoToast() {
    clearTimeout(undoTimer);
    undoTimer = null;
    if (undoToastEl) {
      undoToastEl.remove();
      undoToastEl = null;
    }
  }

  function showUndoToast(anchorCard, message, editor, previousText) {
    hideUndoToast();
    lastUndoRecord = { editor, previousText };
    const el = document.createElement('div');
    el.className = 'agy-iprompt-toast';
    el.setAttribute('data-agy-iprompt-root', 'toast');
    el.innerHTML = `<span>${ipEscapeHtml(message)}</span><button type="button" class="agy-iprompt-toast-action">撤销还原</button>`;
    el.querySelector('button').addEventListener('click', () => {
      if (lastUndoRecord && lastUndoRecord.editor?.isConnected) {
        writeEditorText(lastUndoRecord.editor, lastUndoRecord.previousText, { append: false });
        const inst = mounted.get(anchorCard);
        if (inst) inst.scheduleRefresh(0);
      }
      hideUndoToast();
    });
    document.body.appendChild(el);
    positionPopoverAbove(el, anchorCard, { align: 'left', offsetY: 8 });
    undoToastEl = el;
    undoTimer = setTimeout(hideUndoToast, 3200);
  }

  function showHover(matchObj, slotIndex, slotBtn) {
    hideHover();
    const p = matchObj.prompt;
    const settings = ctx.getSettings();
    const shortcutLabel = settings.shortcutModifier === 'Off' ? '' : `${settings.shortcutModifier}+${slotIndex + 1}`;

    const el = document.createElement('div');
    el.className = 'agy-iprompt-popover agy-iprompt-hover-card';
    el.setAttribute('data-agy-iprompt-root', 'hover');

    const tagsHtml = [
      ...(p.keywords || []).slice(0, 4).map(k => `<span class="agy-iprompt-pill">${ipEscapeHtml(k)}</span>`),
      ...(p.tags || []).slice(0, 4).map(t => `<span class="agy-iprompt-pill agy-iprompt-pill--primary">#${ipEscapeHtml(t)}</span>`)
    ].join('');

    el.innerHTML = `
      <div class="agy-iprompt-hover-head">
        <div class="agy-iprompt-hover-title">${p.pinned ? '★ ' : ''}${ipEscapeHtml(p.title)}</div>
        <span class="agy-iprompt-pill">${ipEscapeHtml((matchObj.reasons || []).slice(0, 2).join(' / ') || '匹配')}</span>
      </div>
      ${tagsHtml ? `<div class="agy-iprompt-hover-tags">${tagsHtml}</div>` : ''}
      <div class="agy-iprompt-hover-body">${ipEscapeHtml(p.content)}</div>
      <div class="agy-iprompt-hover-foot">
        <span>点击替换 | Shift+点击追加 | 右键编辑</span>
        <span>${ipEscapeHtml(shortcutLabel)}</span>
      </div>
    `;
    document.body.appendChild(el);
    positionPopoverAbove(el, slotBtn, { align: 'left', offsetY: 8 });
    hoverEl = el;
  }

  function applyMatchToEditor(inst, prompt, { forceAppend = false } = {}) {
    const settings = ctx.getSettings();
    const shouldAppend = forceAppend ||
      prompt.insertMode === 'append' ||
      (prompt.insertMode === 'default' && settings.defaultInsertMode === 'append');
    const res = writeEditorText(inst.editor, prompt.content, { append: shouldAppend });
    if (!res.ok) return;
    hideHover();
    closePopover();
    void ctx.rpc('prompt.use', { id: prompt.id }).catch(() => {});
    inst.page = 0;
    inst.scheduleRefresh(0);
    showUndoToast(
      inst.card,
      shouldAppend ? `已追加「${prompt.title}」` : `已填入「${prompt.title}」`,
      inst.editor,
      res.previousText
    );
  }

  function openMorePopover(inst, anchorBtn) {
    if (activePopover?.kind === 'more' && activePopover.card === inst.card) {
      closePopover();
      return;
    }
    closePopover();
    hideHover();

    const el = document.createElement('div');
    el.className = 'agy-iprompt-popover agy-iprompt-list-popover';
    el.setAttribute('data-agy-iprompt-root', 'more-popover');

    el.innerHTML = `
      <div class="agy-iprompt-pop-header">
        <div class="agy-iprompt-pop-row">
          <strong style="font-size:12px;">全部匹配结果（共 ${inst.matches.length} 条）</strong>
          <button type="button" class="agy-iprompt-link-btn" data-close>关闭</button>
        </div>
      </div>
      <div class="agy-iprompt-scroll">
        ${inst.matches.map((m, i) => `
          <div class="agy-iprompt-row-item">
            <button type="button" class="agy-iprompt-row-main" data-pick-more="${i}">
              <div class="agy-iprompt-row-text"><strong>${ipHighlight(m.prompt.title, m.matchedTokens)}</strong></div>
              <div class="agy-iprompt-row-meta">
                <span>${ipEscapeHtml((m.reasons || [])[0] || '')}</span>
                <span>|</span>
                <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${ipEscapeHtml(m.prompt.content.replace(/\s+/g, ' ').slice(0, 60))}</span>
              </div>
            </button>
            <div class="agy-iprompt-row-tools">
              <button type="button" class="agy-iprompt-mini-btn" title="编辑此 Prompt" data-edit-more="${ipEscapeHtml(m.prompt.id)}">✎</button>
            </div>
          </div>
        `).join('')}
      </div>
    `;

    el.querySelector('[data-close]').addEventListener('click', closePopover);
    el.querySelectorAll('[data-pick-more]').forEach(btn => {
      btn.addEventListener('click', e => {
        const m = inst.matches[Number(btn.dataset.pickMore)];
        if (m) applyMatchToEditor(inst, m.prompt, { forceAppend: e.shiftKey });
      });
    });
    el.querySelectorAll('[data-edit-more]').forEach(btn => {
      btn.addEventListener('click', () => {
        closePopover();
        ctx.openWorkbench('prompts', btn.dataset.editMore);
      });
    });

    anchorBtn.setAttribute('data-active', 'true');
    document.body.appendChild(el);
    positionPopoverAbove(el, anchorBtn, { align: 'right', offsetY: 8 });
    activePopover = { kind: 'more', el, anchorEl: anchorBtn, card: inst.card, editor: inst.editor };
  }

  function renderHistoryBody(el, inst) {
    const allHistory = ctx.getHistory();
    const settings = ctx.getSettings();
    const currentProject = detectCurrentProject(inst.card);
    const q = historySearch.trim().toLowerCase();

    let filtered = [...allHistory];
    if (historyFilter === 'pinned') filtered = filtered.filter(h => h.pinned);
    else if (historyFilter === 'project' && currentProject) {
      const targetProj = currentProject.toLowerCase();
      filtered = filtered.filter(h => {
        const norm = (h.project ? extractProjectNameFromTitle(h.project) || h.project : '').toLowerCase();
        return norm === targetProj;
      });
    }
    if (q) {
      filtered = filtered.filter(h =>
        h.content.toLowerCase().includes(q) ||
        (h.project || '').toLowerCase().includes(q)
      );
    }

    const pinned = filtered
      .filter(h => h.pinned)
      .sort((a, b) => (b.pinnedAt || b.lastSentAt) - (a.pinnedAt || a.lastSentAt));
    const recent = filtered
      .filter(h => !h.pinned)
      .sort((a, b) => b.lastSentAt - a.lastSentAt);

    const listEl = el.querySelector('[data-history-list]');
    const statEl = el.querySelector('[data-history-stat]');
    const unpinnedTotal = allHistory.filter(h => !h.pinned).length;
    const pinnedTotal = allHistory.filter(h => h.pinned).length;
    statEl.textContent = `普通 ${unpinnedTotal} / ${settings.maxUnpinnedHistory} | 收藏 ${pinnedTotal}`;

    if (!pinned.length && !recent.length) {
      listEl.innerHTML = `<div class="agy-iprompt-empty">${allHistory.length ? '没有匹配该条件的历史输入' : '暂无发送历史，发送消息后会自动记录到这里'}</div>`;
      return;
    }

    const renderRow = item => {
      const projectLabel = item.project ? extractProjectNameFromTitle(item.project) || item.project : '';
      return `
      <div class="agy-iprompt-row-item">
        <button type="button" class="agy-iprompt-row-main" data-hpick="${ipEscapeHtml(item.id)}">
          <div class="agy-iprompt-row-text">${q ? ipHighlight(item.content, [q]) : ipEscapeHtml(item.content)}</div>
          <div class="agy-iprompt-row-meta">
            <span class="agy-iprompt-row-time">${ipFormatRelTime(item.lastSentAt)}</span>
            ${projectLabel ? `<span class="agy-iprompt-pill" title="${ipEscapeHtml(item.project)}">${ipEscapeHtml(projectLabel)}</span>` : ''}
          </div>
        </button>
        <div class="agy-iprompt-row-tools">
          <button type="button" class="agy-iprompt-mini-btn" data-hpin="${ipEscapeHtml(item.id)}" data-pinned="${item.pinned ? 'true' : 'false'}" title="${item.pinned ? '取消置顶收藏' : '收藏并置顶'}">${item.pinned ? '★' : '☆'}</button>
          <button type="button" class="agy-iprompt-mini-btn" data-hpromote="${ipEscapeHtml(item.id)}" title="转为正式 Prompt">↗</button>
          <button type="button" class="agy-iprompt-mini-btn agy-iprompt-mini-btn--danger" data-hdel="${ipEscapeHtml(item.id)}" title="删除">✕</button>
        </div>
      </div>
    `;
    };

    let html = '';
    if (pinned.length) {
      html += `<div class="agy-iprompt-section-label">★ 已收藏置顶 (${pinned.length})</div>`;
      html += pinned.map(renderRow).join('');
    }
    if (recent.length) {
      if (pinned.length) html += `<div class="agy-iprompt-section-label">最近发送 (${recent.length})</div>`;
      html += recent.map(renderRow).join('');
    }
    listEl.innerHTML = html;

    listEl.querySelectorAll('[data-hpick]').forEach(btn => {
      btn.addEventListener('click', e => {
        const item = ctx.getHistory().find(h => h.id === btn.dataset.hpick);
        if (!item) return;
        const res = writeEditorText(inst.editor, item.content, { append: e.shiftKey });
        if (res.ok) {
          closePopover();
          inst.scheduleRefresh(0);
          showUndoToast(inst.card, e.shiftKey ? '已追加历史输入' : '已回填历史输入', inst.editor, res.previousText);
        }
      });
    });

    listEl.querySelectorAll('[data-hpin]').forEach(btn => {
      btn.addEventListener('click', async () => {
        await ctx.rpc('history.togglePin', { id: btn.dataset.hpin }).catch(() => {});
        if (activePopover?.kind === 'history') renderHistoryBody(activePopover.el, inst);
      });
    });

    listEl.querySelectorAll('[data-hpromote]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const res = await ctx.rpc('history.promote', { id: btn.dataset.hpromote }).catch(() => null);
        closePopover();
        if (res?.item?.id) ctx.openWorkbench('prompts', res.item.id);
      });
    });

    listEl.querySelectorAll('[data-hdel]').forEach(btn => {
      btn.addEventListener('click', async () => {
        await ctx.rpc('history.delete', { id: btn.dataset.hdel }).catch(() => {});
        if (activePopover?.kind === 'history') renderHistoryBody(activePopover.el, inst);
      });
    });
  }

  function openHistoryPopover(inst, anchorBtn) {
    if (activePopover?.kind === 'history' && activePopover.card === inst.card) {
      closePopover();
      return;
    }
    closePopover();
    hideHover();

    const el = document.createElement('div');
    el.className = 'agy-iprompt-popover agy-iprompt-list-popover';
    el.setAttribute('data-agy-iprompt-root', 'history-popover');
    el.innerHTML = `
      <div class="agy-iprompt-pop-header">
        <div class="agy-iprompt-pop-row">
          <input type="text" class="agy-iprompt-input" data-history-search placeholder="搜索历史输入..." value="${ipEscapeHtml(historySearch)}" />
          <button type="button" class="agy-iprompt-link-btn" data-close>Esc</button>
        </div>
        <div class="agy-iprompt-pop-row">
          <div class="agy-iprompt-seg">
            <button type="button" class="agy-iprompt-seg-btn" data-hfilter="all" data-active="${historyFilter === 'all'}">全部</button>
            <button type="button" class="agy-iprompt-seg-btn" data-hfilter="pinned" data-active="${historyFilter === 'pinned'}">★ 已收藏</button>
            <button type="button" class="agy-iprompt-seg-btn" data-hfilter="project" data-active="${historyFilter === 'project'}">当前项目</button>
          </div>
          <span style="font-size:11px;color:var(--muted-foreground,#6b7280);">点击回填 | Shift追加</span>
        </div>
      </div>
      <div class="agy-iprompt-scroll" data-history-list></div>
      <div class="agy-iprompt-pop-footer">
        <span data-history-stat></span>
        <button type="button" class="agy-iprompt-link-btn agy-iprompt-link-btn--danger" data-clear-unpinned>清空未收藏</button>
      </div>
    `;

    el.querySelector('[data-close]').addEventListener('click', closePopover);
    const searchEl = el.querySelector('[data-history-search]');
    searchEl.addEventListener('input', e => {
      historySearch = e.target.value;
      renderHistoryBody(el, inst);
    });
    el.querySelectorAll('[data-hfilter]').forEach(btn => {
      btn.addEventListener('click', () => {
        historyFilter = btn.dataset.hfilter;
        el.querySelectorAll('[data-hfilter]').forEach(b => b.setAttribute('data-active', String(b.dataset.hfilter === historyFilter)));
        renderHistoryBody(el, inst);
      });
    });

    let clearConfirm = false;
    const clearBtn = el.querySelector('[data-clear-unpinned]');
    clearBtn.addEventListener('click', async () => {
      if (!clearConfirm) {
        clearConfirm = true;
        clearBtn.textContent = '再次点击确认清空';
        setTimeout(() => {
          clearConfirm = false;
          if (clearBtn.isConnected) clearBtn.textContent = '清空未收藏';
        }, 2500);
        return;
      }
      await ctx.rpc('history.clearUnpinned', {}).catch(() => {});
      clearConfirm = false;
      clearBtn.textContent = '清空未收藏';
      if (activePopover?.kind === 'history') renderHistoryBody(activePopover.el, inst);
    });

    renderHistoryBody(el, inst);
    anchorBtn.setAttribute('data-active', 'true');
    document.body.appendChild(el);
    positionPopoverAbove(el, anchorBtn, { align: 'right', offsetY: 8 });
    activePopover = { kind: 'history', el, anchorEl: anchorBtn, card: inst.card, editor: inst.editor };
    searchEl.focus();
  }

  function renderInstance(inst) {
    const settings = ctx.getSettings();
    if (settings.enabled === false) {
      inst.bar.style.display = 'none';
      return;
    }
    inst.bar.style.display = '';

    const query = readEditorText(inst.editor);
    const matches = ctx.match(query);
    inst.matches = matches;
    const total = matches.length;
    const totalPages = Math.max(1, Math.ceil(total / 3));
    if (inst.page >= totalPages) inst.page = 0;

    inst.bar.classList.toggle('agy-iprompt-bar--idle', total === 0);

    if (total === 0) {
      inst.slotsEl.innerHTML = '';
      inst.pagerEl.style.display = 'none';
      hideHover();
      return;
    }

    const slice = matches.slice(inst.page * 3, inst.page * 3 + 3);
    const frag = document.createDocumentFragment();

    slice.forEach((m, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'agy-iprompt-slot';
      const titleHtml = ipHighlight(m.prompt.title, m.matchedTokens);
      const snipHtml = m.snippet
        ? `<span class="agy-iprompt-slot-snip">${ipHighlight(m.snippet, m.matchedTokens)}</span>`
        : '';
      btn.innerHTML = `
        <span class="agy-iprompt-slot-badge">${idx + 1}</span>
        <span class="agy-iprompt-slot-text"><span class="agy-iprompt-slot-title">${titleHtml}</span>${snipHtml}</span>
      `;
      btn.addEventListener('click', e => {
        e.preventDefault();
        e.stopPropagation();
        applyMatchToEditor(inst, m.prompt, { forceAppend: e.shiftKey });
      });
      btn.addEventListener('contextmenu', e => {
        e.preventDefault();
        e.stopPropagation();
        hideHover();
        ctx.openWorkbench('prompts', m.prompt.id);
      });
      btn.addEventListener('mouseenter', () => {
        clearTimeout(hoverTimer);
        hoverTimer = setTimeout(() => showHover(m, idx, btn), 230);
      });
      btn.addEventListener('mouseleave', () => {
        hideHover();
      });
      frag.appendChild(btn);
    });

    for (let i = slice.length; i < 3; i++) {
      const spacer = document.createElement('div');
      spacer.className = 'agy-iprompt-slot-spacer';
      frag.appendChild(spacer);
    }

    inst.slotsEl.innerHTML = '';
    inst.slotsEl.appendChild(frag);

    if (total > 3) {
      inst.pagerEl.style.display = 'inline-flex';
      inst.moreBtn.textContent = inst.page === 0 ? `+${total - 3}` : `${inst.page + 1}/${totalPages}`;
    } else {
      inst.pagerEl.style.display = 'none';
    }
  }

  function mountBarInCard(inst) {
    const inlineHeader = findInlineComposerHeader(inst.card, inst.editor);
    if (inlineHeader) {
      inst.bar.classList.add('agy-iprompt-bar--inline');
      inst.bar.classList.remove('agy-iprompt-bar--standalone');
      if (inst.bar.parentElement !== inlineHeader) {
        inlineHeader.appendChild(inst.bar);
      }
      return;
    }
    inst.bar.classList.remove('agy-iprompt-bar--inline');
    inst.bar.classList.add('agy-iprompt-bar--standalone');
    const editorBlock = findDirectChildContaining(inst.card, inst.editor);
    if (editorBlock && inst.bar.parentElement !== inst.card) {
      inst.card.insertBefore(inst.bar, editorBlock);
    } else if (!editorBlock && inst.bar.parentElement !== inst.card) {
      inst.card.insertBefore(inst.bar, inst.card.firstChild);
    }
  }

  function attachComposer(card, editor) {
    if (mounted.has(card)) {
      const existing = mounted.get(card);
      if (existing.editor !== editor) existing.editor = editor;
      mountBarInCard(existing);
      return;
    }

    const bar = document.createElement('div');
    bar.className = 'agy-iprompt-bar';
    bar.setAttribute('data-agy-iprompt-root', 'composer-bar');

    const slotsEl = document.createElement('div');
    slotsEl.className = 'agy-iprompt-slots';

    const actionsEl = document.createElement('div');
    actionsEl.className = 'agy-iprompt-actions';

    const pagerEl = document.createElement('div');
    pagerEl.className = 'agy-iprompt-pager';
    pagerEl.style.display = 'none';
    pagerEl.innerHTML = `
      <button type="button" class="agy-iprompt-pager-btn" data-prev title="上一页">‹</button>
      <button type="button" class="agy-iprompt-pager-btn agy-iprompt-pager-count" data-more title="展开全部匹配">+0</button>
      <button type="button" class="agy-iprompt-pager-btn" data-next title="下一页">›</button>
    `;

    const historyBtn = document.createElement('button');
    historyBtn.type = 'button';
    historyBtn.className = 'agy-iprompt-icon-btn';
    historyBtn.title = '输入历史记录（支持收藏置顶）';
    historyBtn.innerHTML = `${SVG_HISTORY}<span>历史</span>`;

    const settingsBtn = document.createElement('button');
    settingsBtn.type = 'button';
    settingsBtn.className = 'agy-iprompt-icon-btn agy-iprompt-icon-btn--square';
    settingsBtn.title = '打开 iPrompt 工作台';
    settingsBtn.innerHTML = SVG_SETTINGS;

    actionsEl.append(pagerEl, historyBtn, settingsBtn);
    bar.append(slotsEl, actionsEl);

    const inst = {
      card,
      editor,
      bar,
      slotsEl,
      pagerEl,
      moreBtn: pagerEl.querySelector('[data-more]'),
      historyBtn,
      settingsBtn,
      matches: [],
      page: 0,
      composing: false,
      debounceTimer: null,
      lastRecordedText: '',
      lastRecordedAt: 0,
      cleanups: [],
      scheduleRefresh(delayOverride) {
        clearTimeout(inst.debounceTimer);
        const ms = typeof delayOverride === 'number' ? delayOverride : (ctx.getSettings().debounceMs ?? 80);
        if (ms <= 0) {
          renderInstance(inst);
          return;
        }
        inst.debounceTimer = setTimeout(() => {
          inst.debounceTimer = null;
          if (!inst.composing) renderInstance(inst);
        }, ms);
      }
    };

    const capturePotentialSend = () => {
      const snapshotText = readEditorText(inst.editor).trim();
      if (!snapshotText) return;
      const project = detectCurrentProject(inst.card);
      setTimeout(() => {
        if (!inst.editor.isConnected) return;
        const afterText = readEditorText(inst.editor).trim();
        // Record only if editor cleared (message was actually sent)
        if (!afterText) {
          const now = Date.now();
          if (snapshotText === inst.lastRecordedText && now - inst.lastRecordedAt < 1500) return;
          inst.lastRecordedText = snapshotText;
          inst.lastRecordedAt = now;
          void ctx.rpc('history.record', { content: snapshotText, project }).catch(() => {});
          inst.page = 0;
          inst.scheduleRefresh(0);
        }
      }, 150);
    };

    const onInput = () => {
      lastFocusedCard = card;
      if (inst.composing) return;
      inst.page = 0;
      inst.scheduleRefresh();
    };
    const onCompStart = () => { inst.composing = true; };
    const onCompEnd = () => {
      inst.composing = false;
      inst.page = 0;
      inst.scheduleRefresh(20);
    };
    const onFocus = () => { lastFocusedCard = card; };
    const onKeyDown = e => {
      lastFocusedCard = card;
      if (e.key === 'Enter' && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey && !e.isComposing && !inst.composing) {
        capturePotentialSend();
        return;
      }
      const settings = ctx.getSettings();
      if (settings.enabled === false || settings.shortcutModifier === 'Off') return;
      const modMatch = settings.shortcutModifier === 'Alt'
        ? (e.altKey && !e.ctrlKey && !e.metaKey)
        : (e.ctrlKey && !e.altKey && !e.metaKey);
      if (!modMatch) return;

      if (e.code === 'Digit1' || e.code === 'Digit2' || e.code === 'Digit3') {
        const idx = Number(e.code.slice(-1)) - 1;
        const slice = inst.matches.slice(inst.page * 3, inst.page * 3 + 3);
        if (slice[idx]) {
          e.preventDefault();
          e.stopPropagation();
          applyMatchToEditor(inst, slice[idx].prompt, { forceAppend: e.shiftKey });
        }
      } else if (e.code === 'BracketLeft' && inst.matches.length > 3) {
        e.preventDefault();
        const totalPages = Math.max(1, Math.ceil(inst.matches.length / 3));
        inst.page = (inst.page - 1 + totalPages) % totalPages;
        renderInstance(inst);
      } else if (e.code === 'BracketRight' && inst.matches.length > 3) {
        e.preventDefault();
        const totalPages = Math.max(1, Math.ceil(inst.matches.length / 3));
        inst.page = (inst.page + 1) % totalPages;
        renderInstance(inst);
      }
    };

    const onCardClickCapture = e => {
      const btn = e.target?.closest?.('button');
      if (btn && isLikelySendButton(btn, card)) {
        capturePotentialSend();
      }
    };

    editor.addEventListener('input', onInput);
    editor.addEventListener('compositionstart', onCompStart);
    editor.addEventListener('compositionend', onCompEnd);
    editor.addEventListener('focus', onFocus);
    editor.addEventListener('keydown', onKeyDown, true);
    card.addEventListener('click', onCardClickCapture, true);

    pagerEl.querySelector('[data-prev]').addEventListener('click', e => {
      e.stopPropagation();
      const totalPages = Math.max(1, Math.ceil(inst.matches.length / 3));
      inst.page = (inst.page - 1 + totalPages) % totalPages;
      renderInstance(inst);
    });
    pagerEl.querySelector('[data-next]').addEventListener('click', e => {
      e.stopPropagation();
      const totalPages = Math.max(1, Math.ceil(inst.matches.length / 3));
      inst.page = (inst.page + 1) % totalPages;
      renderInstance(inst);
    });
    pagerEl.querySelector('[data-more]').addEventListener('click', e => {
      e.stopPropagation();
      openMorePopover(inst, inst.moreBtn);
    });
    pagerEl.addEventListener('wheel', e => {
      if (inst.matches.length <= 3) return;
      e.preventDefault();
      const totalPages = Math.max(1, Math.ceil(inst.matches.length / 3));
      inst.page = e.deltaY > 0 ? (inst.page + 1) % totalPages : (inst.page - 1 + totalPages) % totalPages;
      renderInstance(inst);
    }, { passive: false });

    historyBtn.addEventListener('click', e => {
      e.stopPropagation();
      openHistoryPopover(inst, historyBtn);
    });
    settingsBtn.addEventListener('click', e => {
      e.stopPropagation();
      closePopover();
      hideHover();
      ctx.openWorkbench('prompts');
    });

    inst.cleanups.push(
      () => editor.removeEventListener('input', onInput),
      () => editor.removeEventListener('compositionstart', onCompStart),
      () => editor.removeEventListener('compositionend', onCompEnd),
      () => editor.removeEventListener('focus', onFocus),
      () => editor.removeEventListener('keydown', onKeyDown, true),
      () => card.removeEventListener('click', onCardClickCapture, true)
    );

    mountBarInCard(inst);
    mounted.set(card, inst);
    renderInstance(inst);
  }

  function syncAll() {
    const pairs = findComposerPairs();
    const aliveCards = new Set(pairs.map(p => p.card));

    for (const [card, inst] of mounted) {
      if (!aliveCards.has(card) || !card.isConnected) {
        clearTimeout(inst.debounceTimer);
        for (const fn of inst.cleanups) { try { fn(); } catch {} }
        inst.bar.remove();
        mounted.delete(card);
        if (activePopover?.card === card) closePopover();
      }
    }

    for (const { card, editor } of pairs) {
      attachComposer(card, editor);
    }

    for (const inst of mounted.values()) {
      renderInstance(inst);
    }

    if (activePopover?.kind === 'history') {
      const inst = mounted.get(activePopover.card);
      if (inst) renderHistoryBody(activePopover.el, inst);
    }
  }

  const onDocMouseDown = e => {
    if (!activePopover) return;
    if (activePopover.el.contains(e.target) || activePopover.anchorEl?.contains?.(e.target)) return;
    closePopover();
  };
  const onDocKeyDown = e => {
    if (e.key === 'Escape') {
      hideHover();
      if (activePopover) closePopover();
    }
  };
  const onWinResize = () => {
    hideHover();
    if (activePopover) {
      positionPopoverAbove(activePopover.el, activePopover.anchorEl, { align: 'right', offsetY: 8 });
    }
  };

  document.addEventListener('mousedown', onDocMouseDown, true);
  document.addEventListener('keydown', onDocKeyDown, true);
  window.addEventListener('resize', onWinResize);

  return {
    syncAll,
    getActiveCard: () => (lastFocusedCard?.isConnected ? lastFocusedCard : [...mounted.keys()][0] || null),
    dispose() {
      hideHover();
      closePopover();
      hideUndoToast();
      document.removeEventListener('mousedown', onDocMouseDown, true);
      document.removeEventListener('keydown', onDocKeyDown, true);
      window.removeEventListener('resize', onWinResize);
      for (const inst of mounted.values()) {
        clearTimeout(inst.debounceTimer);
        for (const fn of inst.cleanups) { try { fn(); } catch {} }
        inst.bar.remove();
      }
      mounted.clear();
    }
  };
}
