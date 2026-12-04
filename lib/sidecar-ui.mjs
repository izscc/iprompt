import { timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

function findPreloadJs(env = process.env) {
  const candidates = [
    env.ANTIGRAVITY_APP_DATA_DIR && join(env.ANTIGRAVITY_APP_DATA_DIR, 'lib', 'node_modules', 'sidecar_sdk', 'preload.js'),
    join(homedir(), '.gemini', 'antigravity', 'lib', 'node_modules', 'sidecar_sdk', 'preload.js')
  ].filter(Boolean);
  for (const p of candidates) {
    if (existsSync(p)) {
      try { return readFileSync(p, 'utf8'); } catch {}
    }
  }
  return '';
}

function readJsonBody(req, maxBytes = 8192) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', chunk => {
      raw += chunk;
      if (raw.length > maxBytes) {
        reject(new Error('请求体过大'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!raw.trim()) { resolve({}); return; }
      try { resolve(JSON.parse(raw)); } catch { reject(new Error('JSON 格式无效')); }
    });
    req.on('error', reject);
  });
}

function renderAuxPaneHtml({ version = '1.0.0' } = {}) {
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>iPrompt</title>
  <script src="/preload.js"></script>
  <style>
    :root { color-scheme: light dark; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 16px;
      background: var(--background, #fafafa);
      color: var(--foreground, #1f2328);
      font: 13px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    .card {
      border: 1px solid var(--border, rgba(127,127,127,0.22));
      background: var(--card, rgba(127,127,127,0.05));
      border-radius: 12px;
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    .badge { display: inline-flex; align-items: center; gap: 7px; font-size: 12px; color: var(--muted-foreground, #667085); }
    .dot { width: 8px; height: 8px; border-radius: 50%; background: #f59e0b; flex-shrink: 0; }
    .dot[data-ok="true"] { background: #16a34a; }
    h1 { margin: 0; font-size: 15px; font-weight: 600; }
    p { margin: 0; font-size: 12px; color: var(--muted-foreground, #667085); line-height: 1.55; }
    .stats {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 8px;
    }
    .stat {
      border: 1px solid var(--border, rgba(127,127,127,0.18));
      border-radius: 10px;
      padding: 10px;
      background: var(--background, transparent);
    }
    .stat-num { font-size: 18px; font-weight: 600; font-variant-numeric: tabular-nums; }
    .stat-label { font-size: 11px; color: var(--muted-foreground, #667085); margin-top: 2px; }
    .actions { display: flex; flex-wrap: wrap; gap: 8px; }
    button {
      appearance: none;
      border: 1px solid var(--border, rgba(127,127,127,0.28));
      background: transparent;
      color: inherit;
      border-radius: 8px;
      padding: 7px 12px;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
    }
    button.primary {
      border-color: transparent;
      background: var(--primary, #2563eb);
      color: var(--primary-foreground, #ffffff);
    }
    button:hover { opacity: 0.9; }
    code {
      display: block;
      font-size: 11px;
      padding: 8px 10px;
      border-radius: 8px;
      background: rgba(127,127,127,0.09);
      word-break: break-all;
      color: var(--muted-foreground, #667085);
    }
    .hint { font-size: 11px; color: var(--muted-foreground, #667085); }
  </style>
</head>
<body>
  <div class="card">
    <div class="row">
      <h1>iPrompt</h1>
      <span class="badge"><span id="dot" class="dot"></span><span id="stateText">检测中…</span></span>
    </div>
    <p id="desc">正在连接 Antigravity 主窗口的本地调试接口…</p>

    <div class="stats">
      <div class="stat"><div id="statPrompts" class="stat-num">-</div><div class="stat-label">Prompt 条数</div></div>
      <div class="stat"><div id="statHistory" class="stat-num">-</div><div class="stat-label">历史记录</div></div>
      <div class="stat"><div id="statPinned" class="stat-num">-</div><div class="stat-label">置顶收藏</div></div>
    </div>

    <div class="actions">
      <button id="openBtn" class="primary">在主窗口打开工作台</button>
      <button id="toggleBtn">暂停插件</button>
      <button id="refreshBtn">刷新状态</button>
    </div>

    <div class="hint">数据目录（原子存储与备份）：</div>
    <code id="dataDir">-</code>
    <div class="hint">版本 v${version} | 快捷键默认 Alt+1/2/3（Shift+点击追加）</div>
  </div>
  <script>
    const token = new URLSearchParams(location.search).get('token') || '';
    const headers = token ? { 'X-Sidecar-Token': token, 'Content-Type': 'application/json' } : { 'Content-Type': 'application/json' };
    let currentEnabled = true;

    async function api(path, opts = {}) {
      const res = await fetch(path, { ...opts, headers: { ...headers, ...(opts.headers || {}) } });
      return res.json();
    }

    async function refresh() {
      try {
        const s = await api('/api/status');
        const dot = document.getElementById('dot');
        dot.dataset.ok = s.connected ? 'true' : 'false';
        currentEnabled = s.enabled !== false;
        document.getElementById('stateText').textContent = s.connected
          ? (currentEnabled ? '已连接 (' + s.connectedWindows + ' 窗口)' : '已暂停')
          : '等待调试端口';
        document.getElementById('desc').textContent = s.connected
          ? '输入框三槽实时检索、右侧历史弹窗（含收藏置顶）与左侧栏 iPrompt 工作台均已就绪。'
          : (s.lastError || '未检测到本地调试端口。若你已安装 agy-powertools，可先通过 Powertools 重启启用调试端口，或带 --remote-debugging-port=0 启动 Antigravity。');
        document.getElementById('statPrompts').textContent = String(s.promptCount ?? 0);
        document.getElementById('statHistory').textContent = String(s.historyCount ?? 0);
        document.getElementById('statPinned').textContent = String(s.pinnedHistoryCount ?? 0);
        document.getElementById('dataDir').textContent = s.dataDir || '-';
        document.getElementById('toggleBtn').textContent = currentEnabled ? '暂停插件' : '恢复启用';
      } catch {}
    }

    document.getElementById('openBtn').addEventListener('click', async () => {
      await api('/api/open-workbench', { method: 'POST', body: JSON.stringify({ tab: 'prompts' }) });
    });
    document.getElementById('toggleBtn').addEventListener('click', async () => {
      await api('/api/settings', { method: 'POST', body: JSON.stringify({ enabled: !currentEnabled }) });
      await refresh();
    });
    document.getElementById('refreshBtn').addEventListener('click', refresh);

    refresh();
    setInterval(refresh, 4000);
  </script>
</body>
</html>`;
}

export function startSidecarWebUi({
  version = '1.0.0',
  port = Number(process.env.ANTIGRAVITY_SIDECAR_WEB_PORT || 0),
  token = process.env.ANTIGRAVITY_SIDECAR_UI_TOKEN || '',
  getStatus,
  onOpenWorkbench,
  onUpdateSettings
} = {}) {
  if (!Number.isInteger(port) || port <= 0) {
    return Promise.resolve(async () => {});
  }

  const preloadJs = findPreloadJs(process.env);
  const tokenBuf = token ? Buffer.from(token) : null;

  function isAuthorized(req, url) {
    if (!tokenBuf) return true;
    const provided = String(req.headers['x-sidecar-token'] || url.searchParams.get('token') || '');
    const providedBuf = Buffer.from(provided);
    if (providedBuf.length !== tokenBuf.length) return false;
    return timingSafeEqual(providedBuf, tokenBuf);
  }

  const server = createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://127.0.0.1:${port}`);
    if (req.method === 'GET' && url.pathname === '/preload.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(preloadJs);
      return;
    }
    if (req.method === 'GET' && url.pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(renderAuxPaneHtml({ version }));
      return;
    }
    if (!isAuthorized(req, url)) {
      res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: 'unauthorized' }));
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/status') {
      const status = (await getStatus?.()) || {};
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ version, ...status }));
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/open-workbench') {
      const body = await readJsonBody(req).catch(() => ({}));
      const opened = await onOpenWorkbench?.(body?.tab || 'prompts');
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: Boolean(opened) }));
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/settings') {
      const body = await readJsonBody(req).catch(() => ({}));
      const next = await onUpdateSettings?.(body);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: true, settings: next }));
      return;
    }
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      resolve(() => new Promise(done => server.close(() => done())));
    });
  });
}
