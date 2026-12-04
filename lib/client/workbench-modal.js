// Left sidebar native entry + 3-tab iPrompt Workbench modal (Prompt Library / Input History / Import-Export & Settings).

const SVG_SPARK = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 5.7L20 10.5l-5.2 3.6L16.5 20 12 16.6 7.5 20l1.7-5.9L4 10.5l6.1-1.8L12 3z"/></svg>';

function downloadTextFile(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType || 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function createWorkbenchManager(ctx) {
  let sidebarHost = null;
  let modalBackdrop = null;
  let activeTab = 'prompts'; // 'prompts' | 'history' | 'settings'
  let selectedPromptId = '';
  let isCreatingNew = false;
  let wbQuery = '';
  let wbTagFilter = '全部';
  let wbSort = 'hot'; // 'hot' | 'updated' | 'title'
  let monoEditor = false;
  let wbHistoryQuery = '';
  let wbHistoryFilter = 'all';

  // Draft state for current prompt editor
  let draft = {
    id: '',
    title: '',
    keywords: [],
    tags: [],
    content: '',
    pinned: false,
    insertMode: 'default',
    dirty: false
  };

  // Import staging state
  let importState = {
    rawText: '',
    filename: '',
    strategy: 'merge',
    importHistory: false,
    importSettings: false,
    preview: null,
    error: '',
    statusMsg: ''
  };

  function syncSidebarEntry() {
    const customizations = document.querySelector('a[href="/customizations"]');
    const powertoolsNav = document.querySelector('[data-agy-powertools-root="management-nav"]');
    const navContainer = customizations?.parentElement || document.querySelector('[data-testid="sidebar-navigation-items"]');
    if (!navContainer) return;

    const count = ctx.getPrompts().length;
    if (!sidebarHost || !sidebarHost.isConnected) {
      sidebarHost = document.createElement('div');
      sidebarHost.setAttribute('data-agy-iprompt-root', 'sidebar-entry');
      sidebarHost.innerHTML = `
        <button type="button" class="agy-iprompt-sidebar-item" title="打开 iPrompt 工作台">
          <span class="agy-iprompt-sidebar-left">
            ${SVG_SPARK}
            <span>iPrompt</span>
          </span>
          <span class="agy-iprompt-sidebar-count" data-count>${count}</span>
        </button>
      `;
      sidebarHost.querySelector('button').addEventListener('click', e => {
        e.preventDefault();
        e.stopPropagation();
        open('prompts');
      });

      const anchor = (powertoolsNav && powertoolsNav.parentElement === navContainer)
        ? powertoolsNav
        : (customizations && customizations.parentElement === navContainer ? customizations : null);
      if (anchor) {
        navContainer.insertBefore(sidebarHost, anchor.nextSibling);
      } else {
        navContainer.appendChild(sidebarHost);
      }
    } else {
      const countEl = sidebarHost.querySelector('[data-count]');
      if (countEl) countEl.textContent = String(count);
    }
  }

  function loadPromptIntoDraft(prompt) {
    isCreatingNew = false;
    if (!prompt) {
      selectedPromptId = '';
      draft = { id: '', title: '', keywords: [], tags: [], content: '', pinned: false, insertMode: 'default', dirty: false };
      return;
    }
    selectedPromptId = prompt.id;
    draft = {
      id: prompt.id,
      title: prompt.title || '',
      keywords: [...(prompt.keywords || [])],
      tags: [...(prompt.tags || [])],
      content: prompt.content || '',
      pinned: Boolean(prompt.pinned),
      insertMode: prompt.insertMode || 'default',
      dirty: false
    };
  }

  function startNewPromptDraft() {
    isCreatingNew = true;
    selectedPromptId = '';
    draft = {
      id: '',
      title: '',
      keywords: [],
      tags: [],
      content: '',
      pinned: false,
      insertMode: 'default',
      dirty: true
    };
  }

  function createChipEditor(container, list, placeholder, onChange) {
    function render() {
      container.innerHTML = '';
      list.forEach((val, idx) => {
        const chip = document.createElement('span');
        chip.className = 'agy-iprompt-chip';
        chip.innerHTML = `<span>${ipEscapeHtml(val)}</span><button type="button" class="agy-iprompt-chip-del" aria-label="删除">×</button>`;
        chip.querySelector('button').addEventListener('click', () => {
          list.splice(idx, 1);
          onChange([...list]);
          render();
        });
        container.appendChild(chip);
      });
      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'agy-iprompt-chip-input';
      input.placeholder = list.length ? '继续添加…' : placeholder;
      const commitToken = raw => {
        const parts = String(raw || '').split(/[,，;；]+/).map(s => s.trim()).filter(Boolean);
        let changed = false;
        for (const p of parts) {
          if (!list.some(x => x.toLowerCase() === p.toLowerCase())) {
            list.push(p);
            changed = true;
          }
        }
        if (changed) onChange([...list]);
        render();
      };
      input.addEventListener('keydown', e => {
        if ((e.key === 'Enter' || e.key === ',' || e.key === '，') && !e.isComposing) {
          e.preventDefault();
          if (input.value.trim()) commitToken(input.value);
        } else if (e.key === 'Backspace' && !input.value && list.length) {
          list.pop();
          onChange([...list]);
          render();
        }
      });
      input.addEventListener('blur', () => {
        if (input.value.trim()) commitToken(input.value);
      });
      container.appendChild(input);
    }
    render();
  }

  function renderPromptsTab(bodyEl) {
    const prompts = ctx.getPrompts();
    if (!isCreatingNew) {
      if (!selectedPromptId && prompts.length) {
        loadPromptIntoDraft(prompts[0]);
      } else if (selectedPromptId) {
        const found = prompts.find(p => p.id === selectedPromptId);
        if (found && !draft.dirty && draft.id !== found.id) {
          loadPromptIntoDraft(found);
        } else if (!found && prompts.length && draft.id) {
          loadPromptIntoDraft(prompts[0]);
        }
      }
    }

    const allTags = ['全部', '★ 置顶', ...new Set(prompts.flatMap(p => p.tags || []))];
    let filtered = [...prompts];
    if (wbTagFilter === '★ 置顶') filtered = filtered.filter(p => p.pinned);
    else if (wbTagFilter !== '全部') filtered = filtered.filter(p => (p.tags || []).includes(wbTagFilter));

    if (wbQuery.trim()) {
      const matched = matchPrompts(filtered, wbQuery, {
        enablePinyin: ctx.getSettings().enablePinyin !== false,
        minTriggerChars: 1,
        limit: 500
      });
      filtered = matched.map(m => m.prompt);
    } else if (wbSort === 'hot') {
      filtered.sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (b.useCount || 0) - (a.useCount || 0) || (b.updatedAt || 0) - (a.updatedAt || 0));
    } else if (wbSort === 'updated') {
      filtered.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    } else {
      filtered.sort((a, b) => String(a.title || '').localeCompare(String(b.title || ''), 'zh-CN'));
    }

    const currentMeta = prompts.find(p => p.id === draft.id);

    bodyEl.innerHTML = `
      <div class="agy-iprompt-wb-left">
        <div class="agy-iprompt-wb-left-top">
          <div style="display:flex;gap:6px;">
            <input type="text" class="agy-iprompt-input" data-wb-search placeholder="搜索标题 / 关键词 / 拼音..." value="${ipEscapeHtml(wbQuery)}" />
            <button type="button" class="agy-iprompt-btn agy-iprompt-btn--primary" style="flex-shrink:0;" data-wb-new>+ 新建</button>
          </div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;min-width:0;">
            <div style="display:flex;gap:4px;overflow-x:auto;padding-bottom:2px;flex:1 1 auto;min-width:0;" data-wb-tags>
              ${allTags.map(t => `<button type="button" class="agy-iprompt-seg-btn" style="border:1px solid var(--border,rgba(127,127,127,0.2));white-space:nowrap;" data-wb-tag="${ipEscapeHtml(t)}" data-active="${wbTagFilter === t}">${ipEscapeHtml(t)}</button>`).join('')}
            </div>
            <select class="agy-iprompt-select" data-wb-sort title="排序方式" style="flex-shrink:0;">
              <option value="hot" ${wbSort === 'hot' ? 'selected' : ''}>智能热度</option>
              <option value="updated" ${wbSort === 'updated' ? 'selected' : ''}>最近更新</option>
              <option value="title" ${wbSort === 'title' ? 'selected' : ''}>按标题</option>
            </select>
          </div>
        </div>
        <div class="agy-iprompt-wb-list agy-iprompt-scroll" data-wb-list>
          ${isCreatingNew ? `
            <div class="agy-iprompt-wb-card" data-selected="true" style="cursor:default;">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
                <span style="font-size:12px;font-weight:600;color:var(--primary,#2563eb);">+ 新建 Prompt（草稿）</span>
                <span class="agy-iprompt-pill agy-iprompt-pill--primary">未保存</span>
              </div>
              <div style="margin-top:4px;font-size:11px;color:var(--muted-foreground,#6b7280);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${ipEscapeHtml(draft.title || '请在右侧填写标题与正文')}</div>
            </div>
          ` : ''}
          ${filtered.length ? filtered.map(p => `
            <button type="button" class="agy-iprompt-wb-card" data-wb-pid="${ipEscapeHtml(p.id)}" data-selected="${!isCreatingNew && p.id === draft.id}">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
                <span style="font-size:12px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${p.pinned ? '★ ' : ''}${ipEscapeHtml(p.title)}</span>
                <span style="font-size:11px;color:var(--muted-foreground,#6b7280);flex-shrink:0;font-variant-numeric:tabular-nums;">${p.useCount || 0}次</span>
              </div>
              <div style="margin-top:5px;display:flex;flex-wrap:wrap;gap:4px;">
                ${(p.keywords || []).slice(0, 3).map(k => `<span class="agy-iprompt-pill">${ipEscapeHtml(k)}</span>`).join('')}
                ${(p.tags || []).slice(0, 2).map(t => `<span class="agy-iprompt-pill agy-iprompt-pill--primary">#${ipEscapeHtml(t)}</span>`).join('')}
              </div>
            </button>
          `).join('') : '<div class="agy-iprompt-empty">暂无匹配的 Prompt，点击右上角「+ 新建」添加</div>'}
        </div>
      </div>

      <div class="agy-iprompt-wb-right">
        <div class="agy-iprompt-wb-form agy-iprompt-scroll">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
            <input type="text" class="agy-iprompt-input" data-ed-title placeholder="输入 Prompt 标题（如：代码审查与风险排查）" value="${ipEscapeHtml(draft.title)}" style="flex:1 1 220px;font-size:14px;font-weight:600;" />
            <div style="display:flex;align-items:center;gap:10px;font-size:12px;">
              <label style="display:inline-flex;align-items:center;gap:5px;cursor:pointer;">
                <input type="checkbox" data-ed-pinned ${draft.pinned ? 'checked' : ''} />
                <span>置顶</span>
              </label>
              <select class="agy-iprompt-select" data-ed-insert-mode>
                <option value="default" ${draft.insertMode === 'default' ? 'selected' : ''}>插入：跟随全局</option>
                <option value="replace" ${draft.insertMode === 'replace' ? 'selected' : ''}>插入：整段替换</option>
                <option value="append" ${draft.insertMode === 'append' ? 'selected' : ''}>插入：末尾追加</option>
              </select>
            </div>
          </div>

          <div class="agy-iprompt-grid-2">
            <div>
              <label class="agy-iprompt-field-label">触发关键词 / 别名（回车或逗号添加，最高检索权重）</label>
              <div class="agy-iprompt-chips-box" data-ed-keywords></div>
            </div>
            <div>
              <label class="agy-iprompt-field-label">分类标签（回车或逗号添加）</label>
              <div class="agy-iprompt-chips-box" data-ed-tags></div>
            </div>
          </div>

          <div>
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:5px;">
              <label class="agy-iprompt-field-label" style="margin:0;">Prompt 正文</label>
              <div style="display:flex;align-items:center;gap:8px;font-size:11px;color:var(--muted-foreground,#6b7280);">
                <button type="button" class="agy-iprompt-link-btn" data-ed-mono>${monoEditor ? '切为正文字体' : '切为等宽字体'}</button>
                <button type="button" class="agy-iprompt-link-btn" data-ed-copy>复制正文</button>
                <span data-ed-chars>${draft.content.length} 字</span>
              </div>
            </div>
            <textarea class="agy-iprompt-textarea ${monoEditor ? 'agy-iprompt-textarea--mono' : ''}" data-ed-content placeholder="在此编写完整 Prompt 内容...">${ipEscapeHtml(draft.content)}</textarea>
          </div>

          <div class="agy-iprompt-card-box" style="padding:10px 12px;">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12px;">
              <strong>匹配效果实时测试</strong>
              <span data-ed-test-result style="color:var(--muted-foreground,#6b7280);">输入测试词验证中文/拼音/关键词命中</span>
            </div>
            <input type="text" class="agy-iprompt-input" data-ed-test-input placeholder="试试输入中文、拼音首字母或关键词，例如：dm / review / 排查" />
          </div>
        </div>

        <div class="agy-iprompt-wb-foot">
          <div style="display:flex;align-items:center;gap:8px;">
            ${isCreatingNew && prompts.length ? '<button type="button" class="agy-iprompt-btn" data-ed-cancel-new>取消新建</button>' : ''}
            ${draft.id ? '<button type="button" class="agy-iprompt-btn agy-iprompt-btn--danger" data-ed-delete>删除</button>' : ''}
            ${draft.id ? '<button type="button" class="agy-iprompt-btn" data-ed-duplicate>创建副本</button>' : ''}
            <span style="font-size:11px;color:var(--muted-foreground,#6b7280);">${currentMeta ? `已使用 ${currentMeta.useCount || 0} 次` : '新建空白 Prompt，保存后立即生效'}</span>
          </div>
          <div style="display:flex;align-items:center;gap:10px;">
            <span data-ed-status style="font-size:12px;color:#16a34a;"></span>
            <button type="button" class="agy-iprompt-btn agy-iprompt-btn--primary" data-ed-save>${isCreatingNew ? '创建并保存' : '保存更改'}</button>
          </div>
        </div>
      </div>
    `;

    // Wire left panel events
    const searchInput = bodyEl.querySelector('[data-wb-search]');
    searchInput.addEventListener('input', e => {
      wbQuery = e.target.value;
      const pos = searchInput.selectionStart;
      renderCurrentTab();
      const nextInput = modalBackdrop?.querySelector('[data-wb-search]');
      if (nextInput) { nextInput.focus(); nextInput.setSelectionRange(pos, pos); }
    });
    bodyEl.querySelector('[data-wb-new]').addEventListener('click', () => {
      startNewPromptDraft();
      renderCurrentTab();
      modalBackdrop?.querySelector('[data-ed-title]')?.focus();
    });
    bodyEl.querySelector('[data-ed-cancel-new]')?.addEventListener('click', () => {
      const first = ctx.getPrompts()[0] || null;
      loadPromptIntoDraft(first);
      renderCurrentTab();
    });
    bodyEl.querySelectorAll('[data-wb-tag]').forEach(btn => {
      btn.addEventListener('click', () => {
        wbTagFilter = btn.dataset.wbTag;
        renderCurrentTab();
      });
    });
    bodyEl.querySelector('[data-wb-sort]').addEventListener('change', e => {
      wbSort = e.target.value;
      renderCurrentTab();
    });
    bodyEl.querySelectorAll('[data-wb-pid]').forEach(btn => {
      btn.addEventListener('click', () => {
        const target = ctx.getPrompts().find(p => p.id === btn.dataset.wbPid);
        if (target) {
          loadPromptIntoDraft(target);
          renderCurrentTab();
        }
      });
    });

    // Wire right editor events
    const titleEl = bodyEl.querySelector('[data-ed-title]');
    const pinnedEl = bodyEl.querySelector('[data-ed-pinned]');
    const modeEl = bodyEl.querySelector('[data-ed-insert-mode]');
    const contentEl = bodyEl.querySelector('[data-ed-content]');
    const charsEl = bodyEl.querySelector('[data-ed-chars]');
    const testInput = bodyEl.querySelector('[data-ed-test-input]');
    const testResult = bodyEl.querySelector('[data-ed-test-result]');
    const statusEl = bodyEl.querySelector('[data-ed-status]');

    const updateSandbox = () => {
      const q = testInput.value.trim();
      if (!q) {
        testResult.textContent = '输入测试词验证中文/拼音/关键词命中';
        testResult.style.color = 'var(--muted-foreground,#6b7280)';
        return;
      }
      const res = matchPrompts([{
        id: draft.id || 'draft',
        title: draft.title,
        keywords: draft.keywords,
        tags: draft.tags,
        content: draft.content,
        pinned: draft.pinned,
        useCount: currentMeta?.useCount || 0,
        lastUsedAt: currentMeta?.lastUsedAt || 0
      }], q, { enablePinyin: ctx.getSettings().enablePinyin !== false, minTriggerChars: 1 });
      if (res.length) {
        testResult.textContent = `命中 | 得分 ${res[0].score} | ${res[0].reasons.join(' + ')}`;
        testResult.style.color = '#16a34a';
      } else {
        testResult.textContent = '未命中该测试词，可补充触发关键词';
        testResult.style.color = '#d97706';
      }
    };

    createChipEditor(bodyEl.querySelector('[data-ed-keywords]'), draft.keywords, '如 review, 代码审查', next => {
      draft.keywords = next;
      draft.dirty = true;
      updateSandbox();
    });
    createChipEditor(bodyEl.querySelector('[data-ed-tags]'), draft.tags, '如 研发, 写作', next => {
      draft.tags = next;
      draft.dirty = true;
      updateSandbox();
    });

    titleEl.addEventListener('input', e => { draft.title = e.target.value; draft.dirty = true; updateSandbox(); });
    pinnedEl.addEventListener('change', e => { draft.pinned = e.target.checked; draft.dirty = true; updateSandbox(); });
    modeEl.addEventListener('change', e => { draft.insertMode = e.target.value; draft.dirty = true; });
    contentEl.addEventListener('input', e => {
      draft.content = e.target.value;
      draft.dirty = true;
      charsEl.textContent = `${draft.content.length} 字`;
      updateSandbox();
    });
    testInput.addEventListener('input', updateSandbox);

    bodyEl.querySelector('[data-ed-mono]').addEventListener('click', () => {
      monoEditor = !monoEditor;
      renderCurrentTab();
    });
    bodyEl.querySelector('[data-ed-copy]').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(draft.content || '');
        statusEl.textContent = '已复制正文';
        setTimeout(() => { if (statusEl.isConnected) statusEl.textContent = ''; }, 1600);
      } catch {}
    });

    bodyEl.querySelector('[data-ed-save]').addEventListener('click', async () => {
      if (!draft.title.trim() && !draft.content.trim()) {
        statusEl.style.color = '#dc2626';
        statusEl.textContent = '请至少填写标题或正文';
        return;
      }
      const res = await ctx.rpc('prompt.upsert', {
        prompt: {
          id: draft.id || undefined,
          title: draft.title.trim(),
          keywords: draft.keywords,
          tags: draft.tags,
          content: draft.content,
          pinned: draft.pinned,
          insertMode: draft.insertMode
        }
      }).catch(err => ({ ok: false, error: err?.message }));

      if (res?.ok && res.item) {
        loadPromptIntoDraft(res.item);
        renderCurrentTab();
        const freshStatus = modalBackdrop?.querySelector('[data-ed-status]');
        if (freshStatus) {
          freshStatus.style.color = '#16a34a';
          freshStatus.textContent = '已保存';
          setTimeout(() => { if (freshStatus.isConnected) freshStatus.textContent = ''; }, 1800);
        }
      } else {
        statusEl.style.color = '#dc2626';
        statusEl.textContent = res?.error || '保存失败';
      }
    });

    const dupBtn = bodyEl.querySelector('[data-ed-duplicate]');
    if (dupBtn) {
      dupBtn.addEventListener('click', async () => {
        const res = await ctx.rpc('prompt.upsert', {
          prompt: {
            title: `${draft.title || '未命名'} (副本)`,
            keywords: draft.keywords,
            tags: draft.tags,
            content: draft.content,
            pinned: false,
            insertMode: draft.insertMode
          }
        }).catch(() => null);
        if (res?.ok && res.item) {
          loadPromptIntoDraft(res.item);
          renderCurrentTab();
        }
      });
    }

    const delBtn = bodyEl.querySelector('[data-ed-delete]');
    if (delBtn) {
      let confirmDel = false;
      delBtn.addEventListener('click', async () => {
        if (!confirmDel) {
          confirmDel = true;
          delBtn.textContent = '确认删除？';
          setTimeout(() => {
            confirmDel = false;
            if (delBtn.isConnected) delBtn.textContent = '删除';
          }, 2500);
          return;
        }
        const delId = draft.id;
        await ctx.rpc('prompt.delete', { id: delId }).catch(() => {});
        selectedPromptId = '';
        draft.id = '';
        draft.dirty = false;
        renderCurrentTab();
      });
    }
  }

  function renderHistoryTab(bodyEl) {
    const all = ctx.getHistory();
    const settings = ctx.getSettings();
    const q = wbHistoryQuery.trim().toLowerCase();
    let list = [...all];
    if (wbHistoryFilter === 'pinned') list = list.filter(h => h.pinned);
    if (q) list = list.filter(h => h.content.toLowerCase().includes(q) || (h.project || '').toLowerCase().includes(q));

    const pinned = list.filter(h => h.pinned).sort((a, b) => (b.pinnedAt || b.lastSentAt) - (a.pinnedAt || a.lastSentAt));
    const recent = list.filter(h => !h.pinned).sort((a, b) => b.lastSentAt - a.lastSentAt);
    const ordered = [...pinned, ...recent];

    const unpinnedCount = all.filter(h => !h.pinned).length;
    const pinnedCount = all.filter(h => h.pinned).length;

    bodyEl.innerHTML = `
      <div class="agy-iprompt-wb-form agy-iprompt-scroll" style="width:100%;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
          <div style="display:flex;align-items:center;gap:8px;flex:1 1 260px;">
            <input type="text" class="agy-iprompt-input" data-wb-hsearch placeholder="搜索历史输入或项目名..." value="${ipEscapeHtml(wbHistoryQuery)}" style="max-width:300px;" />
            <div class="agy-iprompt-seg">
              <button type="button" class="agy-iprompt-seg-btn" data-wb-hfilter="all" data-active="${wbHistoryFilter === 'all'}">全部 (${all.length})</button>
              <button type="button" class="agy-iprompt-seg-btn" data-wb-hfilter="pinned" data-active="${wbHistoryFilter === 'pinned'}">★ 已收藏 (${pinnedCount})</button>
            </div>
          </div>
          <div style="display:flex;align-items:center;gap:10px;font-size:12px;color:var(--muted-foreground,#6b7280);">
            <span>普通历史 ${unpinnedCount} / ${settings.maxUnpinnedHistory}</span>
            <button type="button" class="agy-iprompt-btn agy-iprompt-btn--danger" data-wb-hclear>清空未收藏</button>
          </div>
        </div>

        <div style="display:flex;flex-direction:column;gap:8px;">
          ${ordered.length ? ordered.map(h => `
            <div class="agy-iprompt-card-box" style="flex-direction:row;align-items:flex-start;justify-content:space-between;gap:12px;padding:12px 14px;">
              <div style="min-width:0;flex:1 1 auto;">
                <div style="font-size:12px;line-height:1.55;white-space:pre-wrap;word-break:break-word;">${ipEscapeHtml(h.content)}</div>
                <div style="margin-top:6px;display:flex;align-items:center;gap:8px;font-size:11px;color:var(--muted-foreground,#6b7280);">
                  <span>${h.pinned ? '★ 已收藏置顶' : '最近发送'}</span>
                  <span>|</span>
                  <span>${ipFormatRelTime(h.lastSentAt)}</span>
                  ${h.project ? `<span>|</span><span class="agy-iprompt-pill">${ipEscapeHtml(h.project)}</span>` : ''}
                  ${h.useCount > 1 ? `<span>|</span><span>发送 ${h.useCount} 次</span>` : ''}
                </div>
              </div>
              <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
                <button type="button" class="agy-iprompt-btn" data-wb-hpin="${ipEscapeHtml(h.id)}">${h.pinned ? '取消置顶' : '★ 收藏置顶'}</button>
                <button type="button" class="agy-iprompt-btn" data-wb-hpromote="${ipEscapeHtml(h.id)}">转为 Prompt</button>
                <button type="button" class="agy-iprompt-btn agy-iprompt-btn--danger" data-wb-hdel="${ipEscapeHtml(h.id)}">删除</button>
              </div>
            </div>
          `).join('') : '<div class="agy-iprompt-empty">暂无历史输入记录。在 Antigravity 中发送消息后会自动记录在这里。</div>'}
        </div>
      </div>
    `;

    const hsearch = bodyEl.querySelector('[data-wb-hsearch]');
    hsearch.addEventListener('input', e => {
      wbHistoryQuery = e.target.value;
      const pos = hsearch.selectionStart;
      renderCurrentTab();
      const next = modalBackdrop?.querySelector('[data-wb-hsearch]');
      if (next) { next.focus(); next.setSelectionRange(pos, pos); }
    });
    bodyEl.querySelectorAll('[data-wb-hfilter]').forEach(btn => {
      btn.addEventListener('click', () => {
        wbHistoryFilter = btn.dataset.wbHfilter;
        renderCurrentTab();
      });
    });

    let clearConfirmed = false;
    const clearBtn = bodyEl.querySelector('[data-wb-hclear]');
    clearBtn.addEventListener('click', async () => {
      if (!clearConfirmed) {
        clearConfirmed = true;
        clearBtn.textContent = '再次点击确认清空';
        setTimeout(() => {
          clearConfirmed = false;
          if (clearBtn.isConnected) clearBtn.textContent = '清空未收藏';
        }, 2500);
        return;
      }
      await ctx.rpc('history.clearUnpinned', {}).catch(() => {});
      renderCurrentTab();
    });

    bodyEl.querySelectorAll('[data-wb-hpin]').forEach(btn => {
      btn.addEventListener('click', async () => {
        await ctx.rpc('history.togglePin', { id: btn.dataset.wbHpin }).catch(() => {});
        renderCurrentTab();
      });
    });
    bodyEl.querySelectorAll('[data-wb-hpromote]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const res = await ctx.rpc('history.promote', { id: btn.dataset.wbHpromote }).catch(() => null);
        if (res?.item) {
          loadPromptIntoDraft(res.item);
          activeTab = 'prompts';
          renderModal();
        }
      });
    });
    bodyEl.querySelectorAll('[data-wb-hdel]').forEach(btn => {
      btn.addEventListener('click', async () => {
        await ctx.rpc('history.delete', { id: btn.dataset.wbHdel }).catch(() => {});
        renderCurrentTab();
      });
    });
  }

  function renderSettingsTab(bodyEl) {
    const settings = ctx.getSettings();
    const pv = importState.preview;

    bodyEl.innerHTML = `
      <div class="agy-iprompt-wb-form agy-iprompt-scroll" style="width:100%;">
        <div class="agy-iprompt-grid-2">
          <!-- Import Card -->
          <div class="agy-iprompt-card-box">
            <div style="font-size:13px;font-weight:600;">导入 Prompt 库</div>
            <div style="font-size:12px;color:var(--muted-foreground,#6b7280);line-height:1.5;">
              支持 <strong>JSON</strong>（无损备份）、<strong>Markdown</strong>（按 <code>## 标题</code> 分段）及 <strong>CSV</strong> 表格。导入前可预览变更，全量替换前自动创建备份。
            </div>
            <div class="agy-iprompt-dropzone" data-imp-drop>
              <div>点击选择文件或拖拽 .json / .md / .csv 到此处</div>
              ${importState.filename ? `<div style="margin-top:4px;font-weight:600;color:var(--foreground,inherit);">已载入：${ipEscapeHtml(importState.filename)}</div>` : ''}
              <input type="file" accept=".json,.md,.markdown,.csv,.txt" style="display:none;" data-imp-file />
            </div>
            <textarea class="agy-iprompt-textarea agy-iprompt-textarea--mono" style="min-height:84px;" data-imp-paste placeholder="或直接粘贴 JSON / Markdown / CSV 文本后点击「解析预览」...">${ipEscapeHtml(importState.rawText)}</textarea>
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <select class="agy-iprompt-select" data-imp-strategy>
                <option value="merge" ${importState.strategy === 'merge' ? 'selected' : ''}>冲突策略：合并去重（保留现有）</option>
                <option value="overwrite" ${importState.strategy === 'overwrite' ? 'selected' : ''}>冲突策略：覆盖同名 Prompt</option>
                <option value="replace" ${importState.strategy === 'replace' ? 'selected' : ''}>冲突策略：全量替换（自动备份）</option>
              </select>
              <button type="button" class="agy-iprompt-btn agy-iprompt-btn--primary" data-imp-preview-btn>解析预览</button>
            </div>
            ${importState.error ? `<div style="font-size:12px;color:#dc2626;">${ipEscapeHtml(importState.error)}</div>` : ''}
            ${importState.statusMsg ? `<div style="font-size:12px;color:#16a34a;">${ipEscapeHtml(importState.statusMsg)}</div>` : ''}
            ${pv ? `
              <div style="border:1px solid var(--border,rgba(127,127,127,0.28));border-radius:10px;padding:10px;background:var(--card,transparent);display:flex;flex-direction:column;gap:8px;font-size:12px;">
                <div><strong>解析结果（${ipEscapeHtml(pv.format.toUpperCase())}）</strong>：共识别 ${pv.parsedCount} 条（新增 ${pv.toAdd} / 覆盖 ${pv.toUpdate} / 跳过 ${pv.toSkip}${pv.invalidCount ? ` / 无效 ${pv.invalidCount}` : ''}）</div>
                ${pv.sampleTitles?.length ? `<div style="color:var(--muted-foreground,#6b7280);">示例：${ipEscapeHtml(pv.sampleTitles.slice(0, 5).join('、'))}</div>` : ''}
                ${pv.hasHistory ? `<label style="display:inline-flex;align-items:center;gap:6px;"><input type="checkbox" data-imp-history ${importState.importHistory ? 'checked' : ''} /> 同时合并导入 ${pv.historyCount} 条历史记录</label>` : ''}
                ${pv.hasSettings ? `<label style="display:inline-flex;align-items:center;gap:6px;"><input type="checkbox" data-imp-settings ${importState.importSettings ? 'checked' : ''} /> 同时恢复插件偏好设置</label>` : ''}
                <div style="display:flex;justify-content:flex-end;gap:8px;">
                  <button type="button" class="agy-iprompt-btn" data-imp-cancel>取消</button>
                  <button type="button" class="agy-iprompt-btn agy-iprompt-btn--primary" data-imp-confirm>确认导入</button>
                </div>
              </div>
            ` : ''}
          </div>

          <!-- Export Card -->
          <div class="agy-iprompt-card-box">
            <div style="font-size:13px;font-weight:600;">导出与数据目录</div>
            <div style="font-size:12px;color:var(--muted-foreground,#6b7280);line-height:1.5;">
              本地原子存储于 <code>${ipEscapeHtml(ctx.dataDir)}</code>。可随时导出备份或迁移到其他设备。
            </div>
            <div style="display:flex;flex-direction:column;gap:6px;font-size:12px;">
              <label style="display:inline-flex;align-items:center;gap:6px;"><input type="checkbox" data-exp-history checked /> JSON 导出时附带历史记录与置顶收藏</label>
              <label style="display:inline-flex;align-items:center;gap:6px;"><input type="checkbox" data-exp-settings checked /> JSON 导出时附带插件设置</label>
            </div>
            <div style="display:flex;flex-wrap:wrap;gap:8px;">
              <button type="button" class="agy-iprompt-btn agy-iprompt-btn--primary" data-exp-fmt="json">下载 JSON 完整备份</button>
              <button type="button" class="agy-iprompt-btn" data-exp-fmt="markdown">下载 Markdown</button>
              <button type="button" class="agy-iprompt-btn" data-exp-fmt="csv">下载 CSV 表格</button>
              <button type="button" class="agy-iprompt-btn" data-exp-copy-json>复制 JSON</button>
            </div>
            <div data-exp-msg style="font-size:12px;color:#16a34a;"></div>
          </div>
        </div>

        <!-- Preferences Card -->
        <div class="agy-iprompt-card-box">
          <div style="font-size:13px;font-weight:600;">行为与快捷键偏好</div>
          <div class="agy-iprompt-grid-2">
            <label class="agy-iprompt-setting-row">
              <span>启用输入框三槽预览与历史助手</span>
              <input type="checkbox" data-pref="enabled" ${settings.enabled !== false ? 'checked' : ''} />
            </label>
            <label class="agy-iprompt-setting-row">
              <span>空输入框时常驻展示 3 条置顶 / 高频 Prompt</span>
              <input type="checkbox" data-pref="showPinnedWhenEmpty" ${settings.showPinnedWhenEmpty ? 'checked' : ''} />
            </label>
            <label class="agy-iprompt-setting-row">
              <span>启用中文全拼与首字母检索（如 dm 命中代码）</span>
              <input type="checkbox" data-pref="enablePinyin" ${settings.enablePinyin !== false ? 'checked' : ''} />
            </label>
            <div class="agy-iprompt-setting-row">
              <span>三槽位快捷键</span>
              <select class="agy-iprompt-select" data-pref="shortcutModifier">
                <option value="Alt" ${settings.shortcutModifier === 'Alt' ? 'selected' : ''}>Alt + 1 / 2 / 3</option>
                <option value="Ctrl" ${settings.shortcutModifier === 'Ctrl' ? 'selected' : ''}>Ctrl + 1 / 2 / 3</option>
                <option value="Off" ${settings.shortcutModifier === 'Off' ? 'selected' : ''}>关闭快捷键</option>
              </select>
            </div>
            <div class="agy-iprompt-setting-row">
              <span>默认填入方式（Shift+点击始终追加）</span>
              <select class="agy-iprompt-select" data-pref="defaultInsertMode">
                <option value="replace" ${settings.defaultInsertMode !== 'append' ? 'selected' : ''}>整段替换（可撤销）</option>
                <option value="append" ${settings.defaultInsertMode === 'append' ? 'selected' : ''}>末尾换行追加</option>
              </select>
            </div>
            <div class="agy-iprompt-setting-row">
              <span>普通历史最大保留条数（收藏永不淘汰）</span>
              <select class="agy-iprompt-select" data-pref="maxUnpinnedHistory">
                ${[50, 100, 200, 500].map(n => `<option value="${n}" ${settings.maxUnpinnedHistory === n ? 'selected' : ''}>${n} 条</option>`).join('')}
              </select>
            </div>
            <div class="agy-iprompt-setting-row">
              <span>最小触发字符数</span>
              <select class="agy-iprompt-select" data-pref="minTriggerChars">
                ${[1, 2, 3].map(n => `<option value="${n}" ${settings.minTriggerChars === n ? 'selected' : ''}>${n} 个字符</option>`).join('')}
              </select>
            </div>
            <div class="agy-iprompt-setting-row">
              <span>输入防抖延迟</span>
              <select class="agy-iprompt-select" data-pref="debounceMs">
                ${[40, 80, 120, 160].map(n => `<option value="${n}" ${settings.debounceMs === n ? 'selected' : ''}>${n} ms</option>`).join('')}
              </select>
            </div>
          </div>
          <div style="font-size:11px;color:var(--muted-foreground,#6b7280);display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px;padding-top:4px;">
            <span>AGY iPrompt v${ipEscapeHtml(ctx.version)} | 独立命名空间挂载，与 agy-powertools 零冲突共存</span>
            <span>翻页快捷键：Alt+[ / Alt+] 或滚轮</span>
          </div>
        </div>
      </div>
    `;

    // Wire import events
    const dropzone = bodyEl.querySelector('[data-imp-drop]');
    const fileInput = bodyEl.querySelector('[data-imp-file]');
    const pasteEl = bodyEl.querySelector('[data-imp-paste]');
    const stratEl = bodyEl.querySelector('[data-imp-strategy]');

    const runPreview = async () => {
      importState.error = '';
      importState.statusMsg = '';
      if (!importState.rawText.trim()) {
        importState.error = '请先选择文件或粘贴导入内容';
        renderCurrentTab();
        return;
      }
      const res = await ctx.rpc('import.preview', {
        rawText: importState.rawText,
        filename: importState.filename,
        format: 'auto',
        strategy: importState.strategy
      }).catch(err => ({ ok: false, error: err?.message }));
      if (res?.ok) {
        importState.preview = res.preview;
      } else {
        importState.preview = null;
        importState.error = res?.error || '解析失败';
      }
      renderCurrentTab();
    };

    const loadFile = file => {
      if (!file) return;
      importState.filename = file.name;
      const reader = new FileReader();
      reader.onload = () => {
        importState.rawText = String(reader.result || '');
        void runPreview();
      };
      reader.readAsText(file, 'utf-8');
    };

    dropzone.addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', e => loadFile(e.target.files?.[0]));
    dropzone.addEventListener('dragover', e => { e.preventDefault(); dropzone.setAttribute('data-drag', 'true'); });
    dropzone.addEventListener('dragleave', () => dropzone.removeAttribute('data-drag'));
    dropzone.addEventListener('drop', e => {
      e.preventDefault();
      dropzone.removeAttribute('data-drag');
      loadFile(e.dataTransfer?.files?.[0]);
    });
    pasteEl.addEventListener('input', e => {
      importState.rawText = e.target.value;
      importState.filename = '';
    });
    stratEl.addEventListener('change', e => {
      importState.strategy = e.target.value;
      if (importState.preview) void runPreview();
    });
    bodyEl.querySelector('[data-imp-preview-btn]').addEventListener('click', () => { void runPreview(); });

    bodyEl.querySelector('[data-imp-history]')?.addEventListener('change', e => { importState.importHistory = e.target.checked; });
    bodyEl.querySelector('[data-imp-settings]')?.addEventListener('change', e => { importState.importSettings = e.target.checked; });
    bodyEl.querySelector('[data-imp-cancel]')?.addEventListener('click', () => {
      importState.preview = null;
      renderCurrentTab();
    });
    bodyEl.querySelector('[data-imp-confirm]')?.addEventListener('click', async () => {
      const res = await ctx.rpc('import.apply', {
        rawText: importState.rawText,
        filename: importState.filename,
        format: 'auto',
        strategy: importState.strategy,
        importHistory: importState.importHistory,
        importSettings: importState.importSettings
      }).catch(err => ({ ok: false, error: err?.message }));

      if (res?.ok) {
        importState.preview = null;
        importState.rawText = '';
        importState.filename = '';
        importState.error = '';
        importState.statusMsg = `导入完成：新增 ${res.added} 条，覆盖 ${res.updated} 条，跳过 ${res.skipped} 条${res.backupPath ? '（已自动备份旧库）' : ''}`;
      } else {
        importState.error = res?.error || '导入失败';
      }
      renderCurrentTab();
    });

    // Wire export events
    const expMsg = bodyEl.querySelector('[data-exp-msg]');
    bodyEl.querySelectorAll('[data-exp-fmt]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const format = btn.dataset.expFmt;
        const includeHistory = Boolean(bodyEl.querySelector('[data-exp-history]')?.checked);
        const includeSettings = Boolean(bodyEl.querySelector('[data-exp-settings]')?.checked);
        const res = await ctx.rpc('export.generate', { format, includeHistory, includeSettings }).catch(() => null);
        if (res?.ok) {
          downloadTextFile(res.filename, res.content, res.mimeType);
          expMsg.textContent = `已导出 ${res.filename}`;
          setTimeout(() => { if (expMsg.isConnected) expMsg.textContent = ''; }, 2500);
        }
      });
    });
    bodyEl.querySelector('[data-exp-copy-json]').addEventListener('click', async () => {
      const includeHistory = Boolean(bodyEl.querySelector('[data-exp-history]')?.checked);
      const includeSettings = Boolean(bodyEl.querySelector('[data-exp-settings]')?.checked);
      const res = await ctx.rpc('export.generate', { format: 'json', includeHistory, includeSettings }).catch(() => null);
      if (res?.ok) {
        try {
          await navigator.clipboard.writeText(res.content);
          expMsg.textContent = '已复制 JSON 备份到剪贴板';
          setTimeout(() => { if (expMsg.isConnected) expMsg.textContent = ''; }, 2500);
        } catch {}
      }
    });

    // Wire preference controls
    bodyEl.querySelectorAll('[data-pref]').forEach(el => {
      el.addEventListener('change', async () => {
        const key = el.dataset.pref;
        let val;
        if (el.type === 'checkbox') val = el.checked;
        else if (['maxUnpinnedHistory', 'minTriggerChars', 'debounceMs'].includes(key)) val = Number(el.value);
        else val = el.value;
        await ctx.rpc('settings.update', { patch: { [key]: val } }).catch(() => {});
      });
    });
  }

  function renderCurrentTab() {
    if (!modalBackdrop) return;
    const bodyEl = modalBackdrop.querySelector('[data-modal-body]');
    if (!bodyEl) return;
    if (activeTab === 'prompts') renderPromptsTab(bodyEl);
    else if (activeTab === 'history') renderHistoryTab(bodyEl);
    else renderSettingsTab(bodyEl);
  }

  function renderModal() {
    if (!modalBackdrop) return;
    modalBackdrop.querySelectorAll('[data-wtab]').forEach(btn => {
      btn.setAttribute('data-active', String(btn.dataset.wtab === activeTab));
    });
    renderCurrentTab();
  }

  function close() {
    if (!modalBackdrop) return;
    modalBackdrop.remove();
    modalBackdrop = null;
    if (isCreatingNew && !draft.title.trim() && !draft.content.trim()) {
      isCreatingNew = false;
      draft.dirty = false;
    }
    importState.preview = null;
    importState.error = '';
    importState.statusMsg = '';
  }

  function open(tab = 'prompts', promptId = null) {
    activeTab = ['prompts', 'history', 'settings'].includes(tab) ? tab : 'prompts';
    if (promptId) {
      const target = ctx.getPrompts().find(p => p.id === promptId);
      if (target) loadPromptIntoDraft(target);
    } else if (!isCreatingNew && !draft.id && ctx.getPrompts().length) {
      loadPromptIntoDraft(ctx.getPrompts()[0]);
    }

    if (!modalBackdrop) {
      modalBackdrop = document.createElement('div');
      modalBackdrop.className = 'agy-iprompt-modal-backdrop';
      modalBackdrop.setAttribute('data-agy-iprompt-root', 'workbench-modal');
      modalBackdrop.innerHTML = `
        <div class="agy-iprompt-modal" role="dialog" aria-modal="true" aria-label="iPrompt 工作台">
          <div class="agy-iprompt-modal-head">
            <div class="agy-iprompt-modal-brand">
              ${SVG_SPARK}
              <span>iPrompt 工作台</span>
              <span class="agy-iprompt-pill">v${ipEscapeHtml(ctx.version)}</span>
            </div>
            <div class="agy-iprompt-seg">
              <button type="button" class="agy-iprompt-seg-btn" data-wtab="prompts">Prompt 库</button>
              <button type="button" class="agy-iprompt-seg-btn" data-wtab="history">输入历史</button>
              <button type="button" class="agy-iprompt-seg-btn" data-wtab="settings">导入导出与设置</button>
            </div>
            <button type="button" class="agy-iprompt-btn" data-close-modal>关闭 (Esc)</button>
          </div>
          <div class="agy-iprompt-modal-body" data-modal-body></div>
        </div>
      `;
      modalBackdrop.addEventListener('mousedown', e => {
        if (e.target === modalBackdrop) close();
      });
      modalBackdrop.querySelector('[data-close-modal]').addEventListener('click', close);
      modalBackdrop.querySelectorAll('[data-wtab]').forEach(btn => {
        btn.addEventListener('click', () => {
          activeTab = btn.dataset.wtab;
          renderModal();
        });
      });
      document.body.appendChild(modalBackdrop);
    }
    renderModal();
    return true;
  }

  const onEsc = e => {
    if (e.key === 'Escape' && modalBackdrop) {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  };
  document.addEventListener('keydown', onEsc, true);

  return {
    syncSidebarEntry,
    open,
    close,
    onDataChanged() {
      syncSidebarEntry();
      if (modalBackdrop && !draft.dirty) renderModal();
    },
    dispose() {
      document.removeEventListener('keydown', onEsc, true);
      close();
      if (sidebarHost) {
        sidebarHost.remove();
        sidebarHost = null;
      }
    }
  };
}
