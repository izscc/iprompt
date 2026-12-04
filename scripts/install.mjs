import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { atomicWriteJson } from '../lib/atomic-fs.mjs';
import { installationPaths, PLUGIN_ID } from '../lib/paths.mjs';

const PACKAGE_ITEMS = [
  'plugin.json',
  'package.json',
  'assets',
  'lib',
  'sidecars',
  'scripts',
  'install.sh',
  'uninstall.sh',
  'README.md'
];

function checkNodeVersion() {
  const [major, minor] = process.versions.node.split('.').map(Number);
  if (major < 22 || (major === 22 && minor < 13)) {
    throw new Error(`需要 Node.js 22.13 或更高版本，当前为 ${process.versions.node}`);
  }
}

export function installPlugin({
  source = resolve(dirname(fileURLToPath(import.meta.url)), '..'),
  home
} = {}) {
  checkNodeVersion();
  const paths = installationPaths(home);
  const pkg = JSON.parse(readFileSync(join(source, 'package.json'), 'utf8'));

  mkdirSync(dirname(paths.installed), { recursive: true });
  if (existsSync(paths.installed)) {
    rmSync(paths.installed, { recursive: true, force: true });
  }
  mkdirSync(paths.installed, { recursive: true });

  for (const item of PACKAGE_ITEMS) {
    const src = join(source, item);
    if (!existsSync(src)) continue;
    cpSync(src, join(paths.installed, item), { recursive: true, force: true });
  }

  // Register and enable plugin in ~/.gemini/config/config.json
  let config = {};
  if (existsSync(paths.config)) {
    const parsed = JSON.parse(readFileSync(paths.config, 'utf8'));
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      config = parsed;
    }
  }
  config.plugins ||= {};
  config.plugins[PLUGIN_ID] = {
    ...(config.plugins[PLUGIN_ID] && typeof config.plugins[PLUGIN_ID] === 'object' ? config.plugins[PLUGIN_ID] : {}),
    enabled: true
  };
  atomicWriteJson(paths.config, config, { mode: 0o600 });

  mkdirSync(paths.data, { recursive: true });

  return {
    ok: true,
    pluginId: PLUGIN_ID,
    version: pkg.version,
    installedDir: paths.installed,
    dataDir: paths.data,
    configPath: paths.config
  };
}

const isDirect = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isDirect) {
  try {
    const args = process.argv.slice(2);
    const homeIdx = args.indexOf('--home');
    const home = homeIdx >= 0 ? args[homeIdx + 1] : undefined;
    const res = installPlugin({ home });
    if (args.includes('--json')) {
      console.log(JSON.stringify(res, null, 2));
    } else {
      console.log(`已安装 AGY iPrompt v${res.version}`);
      console.log(`安装目录：${res.installedDir}`);
      console.log(`数据目录：${res.dataDir}`);
      console.log('提示：重新打开或刷新 Antigravity 后，Sidecar 将自动启动并接入主界面（与 agy-powertools 零冲突共存）。');
    }
  } catch (err) {
    console.error(`安装失败：${err.message}`);
    process.exitCode = 1;
  }
}
