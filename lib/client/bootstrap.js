// AGY iPrompt client bootstrap: style mount, RPC bridge, pre-indexed matcher cache, and lifecycle management.

function startIPromptClient() {
  const cfg = __AGY_IPROMPT_CONFIG__;
  let snapshot = __AGY_IPROMPT_INITIAL_SNAPSHOT__ || { revision: 0, prompts: [], history: [], settings: {} };
  let indexedPrompts = [];
  let disposed = false;
  let seq = 0;
  const pendingRpc = new Map();

  // Mount isolated style element
  const styleEl = document.createElement('style');
  styleEl.setAttribute('data-agy-iprompt-root', 'style');
  styleEl.textContent = __AGY_IPROMPT_CSS__;
  (document.head || document.documentElement).appendChild(styleEl);

  function rebuildIndex() {
    const enablePinyin = snapshot?.settings?.enablePinyin !== false;
    indexedPrompts = (Array.isArray(snapshot?.prompts) ? snapshot.prompts : [])
      .map(p => preparePromptIndex(p, { enablePinyin }));
  }
  rebuildIndex();

  globalThis.__agyIPromptReceive = (id, reply) => {
    const entry = pendingRpc.get(id);
    if (!entry) return;
    clearTimeout(entry.timer);
    pendingRpc.delete(id);
    if (reply && reply.snapshot) {
      applySnapshot(reply.snapshot);
    }
    if (reply && reply.ok === false && reply.error) {
      entry.reject(new Error(reply.error));
    } else {
      entry.resolve(reply);
    }
  };

  function rpc(method, params = {}, timeoutMs = 8000) {
    const hostFn = globalThis[cfg.binding];
    if (typeof hostFn !== 'function') {
      return Promise.reject(new Error('iPrompt 宿主桥接未就绪'));
    }
    return new Promise((resolve, reject) => {
      const id = `ip_${++seq}`;
      const timer = setTimeout(() => {
        pendingRpc.delete(id);
        reject(new Error(`操作超时：${method}`));
      }, timeoutMs);
      pendingRpc.set(id, { resolve, reject, timer });
      try {
        hostFn(JSON.stringify({ id, method, params }));
      } catch (err) {
        clearTimeout(timer);
        pendingRpc.delete(id);
        reject(err);
      }
    });
  }

  let composerMgr = null;
  let workbenchMgr = null;

  const ctx = {
    version: cfg.version,
    dataDir: cfg.dataDir,
    rpc,
    getPrompts: () => Array.isArray(snapshot?.prompts) ? snapshot.prompts : [],
    getHistory: () => Array.isArray(snapshot?.history) ? snapshot.history : [],
    getSettings: () => snapshot?.settings || {},
    match(query) {
      const s = snapshot?.settings || {};
      return matchPrompts(indexedPrompts, query, {
        enablePinyin: s.enablePinyin !== false,
        minTriggerChars: s.minTriggerChars || 1,
        showPinnedWhenEmpty: Boolean(s.showPinnedWhenEmpty),
        limit: 50
      });
    },
    openWorkbench(tab = 'prompts', promptId = null) {
      return workbenchMgr?.open(tab, promptId) || false;
    }
  };

  function applySnapshot(next) {
    if (!next || typeof next !== 'object') return;
    if (Number(next.revision || 0) < Number(snapshot?.revision || 0)) return;
    snapshot = next;
    rebuildIndex();
    composerMgr?.syncAll();
    workbenchMgr?.onDataChanged();
  }

  composerMgr = createComposerBarManager(ctx);
  workbenchMgr = createWorkbenchManager(ctx);

  let scanTimer = null;
  function scheduleScan() {
    if (disposed || scanTimer) return;
    scanTimer = setTimeout(() => {
      scanTimer = null;
      if (disposed) return;
      workbenchMgr.syncSidebarEntry();
      composerMgr.syncAll();
    }, 90);
  }

  function isOwnMutation(record) {
    const check = node => node && node.nodeType === 1 && (node.hasAttribute('data-agy-iprompt-root') || node.closest?.('[data-agy-iprompt-root]'));
    if (check(record.target)) return true;
    for (const n of record.addedNodes) if (check(n)) return true;
    for (const n of record.removedNodes) if (check(n)) return true;
    return false;
  }

  const observer = new MutationObserver(records => {
    for (const r of records) {
      if (!isOwnMutation(r)) {
        scheduleScan();
        return;
      }
    }
  });

  if (document.body) {
    observer.observe(document.body, { childList: true, subtree: true });
    workbenchMgr.syncSidebarEntry();
    composerMgr.syncAll();
  }

  const rescanInterval = setInterval(() => {
    if (disposed) return;
    workbenchMgr.syncSidebarEntry();
    composerMgr.syncAll();
  }, 2500);

  globalThis.__agyIPrompt = {
    version: cfg.version,
    bundleHash: cfg.bundleHash,
    sync: applySnapshot,
    openWorkbench: (tab, promptId) => workbenchMgr.open(tab, promptId),
    dispose() {
      if (disposed) return;
      disposed = true;
      clearTimeout(scanTimer);
      clearInterval(rescanInterval);
      observer.disconnect();
      for (const entry of pendingRpc.values()) {
        clearTimeout(entry.timer);
        entry.reject(new Error('iPrompt 已卸载'));
      }
      pendingRpc.clear();
      composerMgr.dispose();
      workbenchMgr.dispose();
      styleEl.remove();
      if (globalThis.__agyIPrompt?.bundleHash === cfg.bundleHash) {
        delete globalThis.__agyIPrompt;
      }
    }
  };
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', startIPromptClient, { once: true });
} else {
  startIPromptClient();
}
