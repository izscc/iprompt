import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { devToolsPortFile } from './paths.mjs';
import { applyImport, exportData, previewImport } from './import-export.mjs';

const LIB_DIR = dirname(fileURLToPath(import.meta.url));
const CLIENT_DIR = join(LIB_DIR, 'client');
const HOST_BINDING = '__agyIPromptHost';
const HUB_TITLE_RE = /(?:(?:^| - |\(\d+\) )Antigravity(?:\s*(?:\([^)]+\)|\[[^\]]+\]))?|(?:\s|^)(?:\((?:SSH|WSL):\s*[^)]+\)|\[(?:SSH|WSL):\s*[^\]]+\]))$/;
const HUB_PATH_RE = /^\/(?:c\/[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}|powertools|customizations|automations)(?:\/|$)/;
const AUTH_SCREEN_PATH_RE = /^\/(?:onboarding|login|signin|welcome)(?:\/|$)/;

function isLoopbackPage(target) {
  try {
    const url = new URL(target.url);
    return (
      target.type === 'page' &&
      (url.protocol === 'https:' || url.protocol === 'http:') &&
      ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
    );
  } catch {
    return false;
  }
}

export function isHubTarget(target) {
  if (!isLoopbackPage(target)) return false;
  try {
    const pathname = new URL(target.url).pathname;
    return HUB_TITLE_RE.test(target.title || '') || HUB_PATH_RE.test(pathname) || AUTH_SCREEN_PATH_RE.test(pathname);
  } catch {
    return false;
  }
}

function stripEsmSyntax(source) {
  return String(source || '')
    .replace(/^\s*import\s+[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '')
    .replace(/\bexport\s+(?=(?:async\s+)?(?:function|const|let|var|class)\b)/g, '');
}

export function buildClientBundle({ version, snapshot, dataDir }) {
  const styles = readFileSync(join(CLIENT_DIR, 'styles.css'), 'utf8');
  const pinyinSrc = stripEsmSyntax(readFileSync(join(LIB_DIR, 'pinyin-table.mjs'), 'utf8'));
  const matcherSrc = stripEsmSyntax(readFileSync(join(LIB_DIR, 'matcher.mjs'), 'utf8'));
  const editorBridgeSrc = readFileSync(join(CLIENT_DIR, 'editor-bridge.js'), 'utf8');
  const composerBarSrc = readFileSync(join(CLIENT_DIR, 'composer-bar.js'), 'utf8');
  const workbenchSrc = readFileSync(join(CLIENT_DIR, 'workbench-modal.js'), 'utf8');
  const bootstrapSrc = readFileSync(join(CLIENT_DIR, 'bootstrap.js'), 'utf8');

  const body = [
    pinyinSrc,
    matcherSrc,
    editorBridgeSrc,
    composerBarSrc,
    workbenchSrc,
    bootstrapSrc
  ].join('\n;\n');

  const bundleHash = createHash('sha256').update(version + '\n' + styles + '\n' + body).digest('hex').slice(0, 16);

  const source = `(() => {
  const __AGY_IPROMPT_CONFIG__ = ${JSON.stringify({ version, bundleHash, dataDir, binding: HOST_BINDING })};
  const __AGY_IPROMPT_CSS__ = ${JSON.stringify(styles)};
  const __AGY_IPROMPT_INITIAL_SNAPSHOT__ = ${JSON.stringify(snapshot)};
  if (globalThis.__agyIPrompt && globalThis.__agyIPrompt.version === __AGY_IPROMPT_CONFIG__.version && globalThis.__agyIPrompt.bundleHash === __AGY_IPROMPT_CONFIG__.bundleHash) {
    globalThis.__agyIPrompt.sync?.(__AGY_IPROMPT_INITIAL_SNAPSHOT__);
    return;
  }
  try { globalThis.__agyIPrompt?.dispose?.(); } catch {}
${body}
})();`;

  return { source, bundleHash };
}

export function connectCdp(url) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    const pending = new Map();
    const listeners = new Set();
    let seq = 0;

    const connectTimer = setTimeout(() => {
      try { socket.close(); } catch {}
      reject(new Error('CDP 连接超时'));
    }, 4500);

    const failAll = () => {
      for (const entry of pending.values()) {
        clearTimeout(entry.timer);
        entry.reject(new Error('CDP 已断开'));
      }
      pending.clear();
    };

    socket.addEventListener('error', () => {
      clearTimeout(connectTimer);
      reject(new Error('CDP 不可用'));
    });

    socket.addEventListener('close', failAll);

    socket.addEventListener('message', event => {
      let msg;
      try { msg = JSON.parse(event.data); } catch { return; }
      const entry = pending.get(msg.id);
      if (entry) {
        clearTimeout(entry.timer);
        pending.delete(msg.id);
        if (msg.error) entry.reject(new Error(msg.error.message || 'CDP 调用失败'));
        else entry.resolve(msg.result);
      } else {
        for (const fn of listeners) {
          try { fn(msg); } catch {}
        }
      }
    });

    socket.addEventListener('open', () => {
      clearTimeout(connectTimer);
      resolve({
        socket,
        onEvent: fn => listeners.add(fn),
        send(method, params = {}) {
          if (socket.readyState !== WebSocket.OPEN) {
            return Promise.reject(new Error('CDP 已断开'));
          }
          return new Promise((res, rej) => {
            const id = ++seq;
            const timeoutMs = method === 'Runtime.evaluate' ? 12000 : 5000;
            const timer = setTimeout(() => {
              pending.delete(id);
              rej(new Error(`${method} 超时`));
            }, timeoutMs);
            pending.set(id, { resolve: res, reject: rej, timer });
            socket.send(JSON.stringify({ id, method, params }));
          });
        }
      });
    });
  });
}

export function startNativeHost({
  store,
  version = '1.0.0',
  portFile = devToolsPortFile(),
  pollIntervalMs = 2500
}) {
  const clients = new Map();
  let stopped = false;
  let polling = false;
  let lastError = '';
  let lastLoggedStatus = '';
  let debugPort = null;
  let lastConnectedAt = 0;

  function logStatus(message) {
    if (!message || message === lastLoggedStatus) return;
    lastLoggedStatus = message;
    try { console.log(`[agy-iprompt] ${message}`); } catch {}
  }

  function broadcastSnapshot() {
    const snap = store.getSnapshot();
    const expr = `globalThis.__agyIPrompt?.sync?.(${JSON.stringify(snap)})`;
    for (const client of clients.values()) {
      void client.send('Runtime.evaluate', { expression: expr }).catch(() => {});
    }
  }

  async function handleRpc(request) {
    const method = String(request?.method || '');
    const params = request?.params && typeof request.params === 'object' ? request.params : {};

    if (method === 'snapshot.get') {
      return { ok: true, snapshot: store.getSnapshot() };
    }
    if (method === 'health.get') {
      return {
        ok: true,
        version,
        connectedWindows: clients.size,
        debugPort,
        dataDir: store.paths.dataDir
      };
    }
    if (method === 'prompt.upsert') {
      const item = store.upsertPrompt(params.prompt || params);
      broadcastSnapshot();
      return { ok: true, item, snapshot: store.getSnapshot() };
    }
    if (method === 'prompt.delete') {
      const deleted = store.deletePrompt(params.id);
      if (deleted) broadcastSnapshot();
      return { ok: deleted, snapshot: store.getSnapshot() };
    }
    if (method === 'prompt.use') {
      const item = store.recordPromptUse(params.id);
      if (item) broadcastSnapshot();
      return { ok: Boolean(item), item };
    }
    if (method === 'history.record') {
      const item = store.recordHistory({ content: params.content, project: params.project });
      if (item) broadcastSnapshot();
      return { ok: Boolean(item), item, snapshot: store.getSnapshot() };
    }
    if (method === 'history.togglePin') {
      const item = store.togglePinHistory(params.id);
      if (item) broadcastSnapshot();
      return { ok: Boolean(item), item, snapshot: store.getSnapshot() };
    }
    if (method === 'history.delete') {
      const deleted = store.deleteHistory(params.id);
      if (deleted) broadcastSnapshot();
      return { ok: deleted, snapshot: store.getSnapshot() };
    }
    if (method === 'history.clearUnpinned') {
      const res = store.clearUnpinnedHistory();
      broadcastSnapshot();
      return { ok: true, ...res, snapshot: store.getSnapshot() };
    }
    if (method === 'history.promote') {
      const item = store.promoteHistoryToPrompt(params.id, params.overrides || {});
      if (item) broadcastSnapshot();
      return { ok: Boolean(item), item, snapshot: store.getSnapshot() };
    }
    if (method === 'settings.update') {
      const next = store.updateSettings(params.patch || params);
      broadcastSnapshot();
      return { ok: true, settings: next, snapshot: store.getSnapshot() };
    }
    if (method === 'import.preview') {
      const preview = previewImport(store.getPrompts(), params.rawText || '', {
        format: params.format || 'auto',
        filename: params.filename || '',
        strategy: params.strategy || 'merge'
      });
      return {
        ok: true,
        preview: {
          format: preview.format,
          strategy: preview.strategy,
          parsedCount: preview.parsedCount,
          invalidCount: preview.invalidCount,
          toAdd: preview.toAdd,
          toUpdate: preview.toUpdate,
          toSkip: preview.toSkip,
          existingCount: preview.existingCount,
          conflicts: preview.conflicts,
          sampleTitles: preview.sampleTitles,
          hasHistory: preview.hasHistory,
          historyCount: preview.historyCount,
          hasSettings: preview.hasSettings
        }
      };
    }
    if (method === 'import.apply') {
      const result = applyImport(store, params.rawText || '', {
        format: params.format || 'auto',
        filename: params.filename || '',
        strategy: params.strategy || 'merge',
        importHistory: Boolean(params.importHistory),
        importSettings: Boolean(params.importSettings)
      });
      broadcastSnapshot();
      return result;
    }
    if (method === 'export.generate') {
      const exported = exportData(store, {
        format: params.format || 'json',
        includeHistory: params.includeHistory !== false,
        includeSettings: params.includeSettings !== false
      });
      return { ok: true, ...exported };
    }
    throw new Error(`未知操作：${method}`);
  }

  async function attach(target) {
    const client = await connectCdp(target.webSocketDebuggerUrl);
    const origin = new URL(target.url).origin;
    client.origin = origin;
    client.endpoint = target.webSocketDebuggerUrl;
    client.targetId = target.id;
    client.scriptId = null;

    client.socket.addEventListener('close', () => {
      if (clients.get(target.id) === client) clients.delete(target.id);
    });

    client.onEvent(async event => {
      if (event.method !== 'Runtime.bindingCalled' || event.params?.name !== HOST_BINDING) return;
      let req;
      try { req = JSON.parse(event.params.payload); } catch { return; }
      let reply;
      try {
        reply = await handleRpc(req);
      } catch (err) {
        reply = { ok: false, error: err?.message || '操作失败' };
      }
      try {
        await client.send('Runtime.evaluate', {
          expression: `globalThis.__agyIPromptReceive?.(${JSON.stringify(req.id)}, ${JSON.stringify(reply)})`,
          contextId: event.params.executionContextId
        });
      } catch {}
    });

    await client.send('Runtime.enable');
    await client.send('Page.enable');
    await client.send('Runtime.addBinding', { name: HOST_BINDING });

    const { source, bundleHash } = buildClientBundle({
      version,
      snapshot: store.getSnapshot(),
      dataDir: store.paths.dataDir
    });
    client.bundleHash = bundleHash;

    const added = await client.send('Page.addScriptToEvaluateOnNewDocument', { source });
    client.scriptId = added?.identifier || null;

    const evalRes = await client.send('Runtime.evaluate', { expression: source });
    if (evalRes?.exceptionDetails) {
      throw new Error(evalRes.exceptionDetails.text || '客户端注入异常');
    }

    clients.set(target.id, client);
    lastConnectedAt = Date.now();
    lastError = '';
    logStatus(`已接入原生输入框 (${origin})`);
  }

  async function poll() {
    if (stopped || polling) return;
    polling = true;
    try {
      const rawPort = readFileSync(portFile, 'utf8').split('\n')[0]?.trim();
      const port = Number(rawPort);
      if (!Number.isInteger(port) || port < 1 || port > 65535) {
        throw new Error('未检测到有效的本地调试端口');
      }
      debugPort = port;

      const res = await fetch(`http://127.0.0.1:${port}/json/list`, {
        signal: AbortSignal.timeout(4000)
      });
      if (!res.ok) throw new Error(`调试端口响应异常 (${res.status})`);
      const targets = await res.json();
      if (!Array.isArray(targets)) throw new Error('调试目标列表格式无效');

      const hubs = targets.filter(t =>
        isHubTarget(t) ||
        (isLoopbackPage(t) && clients.get(t.id)?.origin === new URL(t.url).origin)
      );

      if (!hubs.length) {
        logStatus('等待 Antigravity 窗口');
      }

      for (const target of hubs) {
        let client = clients.get(target.id);
        try {
          if (client && (client.origin !== new URL(target.url).origin || client.endpoint !== target.webSocketDebuggerUrl)) {
            try { client.socket.close(); } catch {}
            clients.delete(target.id);
            client = null;
          }
          if (!client) {
            await attach(target);
          } else {
            const { source, bundleHash } = buildClientBundle({
              version,
              snapshot: store.getSnapshot(),
              dataDir: store.paths.dataDir
            });
            const check = await client.send('Runtime.evaluate', {
              expression: `location.origin === ${JSON.stringify(client.origin)} ? ({ alive: Boolean(globalThis.__agyIPrompt), ver: globalThis.__agyIPrompt?.version || '', hash: globalThis.__agyIPrompt?.bundleHash || '', ready: document.readyState !== 'loading' }) : null`,
              returnByValue: true
            });
            const v = check?.result?.value;
            if (v && v.ready && (!v.alive || v.ver !== version || v.hash !== bundleHash)) {
              client.bundleHash = bundleHash;
              const evalRes = await client.send('Runtime.evaluate', { expression: source });
              if (evalRes?.exceptionDetails) throw new Error(evalRes.exceptionDetails.text || '恢复注入失败');
              logStatus('已热重载原生输入框控件');
            }
          }
        } catch (err) {
          lastError = err?.message || '连接窗口失败';
          logStatus(lastError);
          try { clients.get(target.id)?.socket.close(); } catch {}
          clients.delete(target.id);
        }
      }

      const activeIds = new Set(hubs.map(t => t.id));
      for (const [id, client] of clients) {
        if (!activeIds.has(id)) {
          try { client.socket.close(); } catch {}
          clients.delete(id);
        }
      }
      if (clients.size > 0) lastError = '';
    } catch (err) {
      lastError = err?.message || '未检测到 Antigravity 本地调试端口';
      logStatus(lastError);
      for (const client of clients.values()) {
        try { client.socket.close(); } catch {}
      }
      clients.clear();
    } finally {
      polling = false;
    }
  }

  void poll();
  const timer = setInterval(() => { void poll(); }, pollIntervalMs);
  timer.unref?.();

  return {
    broadcastSnapshot,
    async openWorkbench(tab = 'prompts') {
      let opened = false;
      for (const client of clients.values()) {
        try {
          const res = await client.send('Runtime.evaluate', {
            expression: `Boolean(globalThis.__agyIPrompt?.openWorkbench?.(${JSON.stringify(tab)}))`,
            returnByValue: true
          });
          if (res?.result?.value) opened = true;
        } catch {}
      }
      return opened;
    },
    health() {
      const snap = store.getSnapshot();
      return {
        healthy: clients.size > 0,
        connected: clients.size > 0,
        connectedWindows: clients.size,
        debugPort,
        lastConnectedAt,
        lastError,
        dataDir: store.paths.dataDir,
        promptCount: snap.prompts.length,
        historyCount: snap.history.length,
        pinnedHistoryCount: snap.history.filter(h => h.pinned).length,
        enabled: snap.settings.enabled !== false,
        version
      };
    },
    async stop() {
      stopped = true;
      clearInterval(timer);
      for (const client of clients.values()) {
        try {
          if (client.scriptId) {
            await client.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: client.scriptId }).catch(() => {});
          }
          await client.send('Runtime.evaluate', { expression: 'try { globalThis.__agyIPrompt?.dispose?.(); } catch {}' }).catch(() => {});
        } catch {}
        try { client.socket.close(); } catch {}
      }
      clients.clear();
    }
  };
}
