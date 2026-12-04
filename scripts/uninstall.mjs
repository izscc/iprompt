import { existsSync, readFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { atomicWriteJson } from '../lib/atomic-fs.mjs';
import { installationPaths, PLUGIN_ID } from '../lib/paths.mjs';

export function uninstallPlugin({ home, purgeData = false } = {}) {
  const paths = installationPaths(home);
  if (existsSync(paths.installed)) {
    rmSync(paths.installed, { recursive: true, force: true });
  }
  if (existsSync(paths.config)) {
    try {
      const config = JSON.parse(readFileSync(paths.config, 'utf8'));
      if (config?.plugins && Object.hasOwn(config.plugins, PLUGIN_ID)) {
        delete config.plugins[PLUGIN_ID];
        atomicWriteJson(paths.config, config, { mode: 0o600 });
      }
    } catch {}
  }
  if (purgeData && existsSync(paths.data)) {
    rmSync(paths.data, { recursive: true, force: true });
  }
  return {
    ok: true,
    pluginId: PLUGIN_ID,
    removedDir: paths.installed,
    purgedData: Boolean(purgeData),
    dataDir: paths.data
  };
}

const isDirect = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isDirect) {
  try {
    const args = process.argv.slice(2);
    const homeIdx = args.indexOf('--home');
    const home = homeIdx >= 0 ? args[homeIdx + 1] : undefined;
    const purgeData = args.includes('--purge-data');
    const res = uninstallPlugin({ home, purgeData });
    console.log(`已卸载 AGY iPrompt（${res.removedDir}）`);
    if (res.purgedData) console.log(`已清理用户数据目录：${res.dataDir}`);
    else console.log(`已保留你的 Prompt 与历史数据：${res.dataDir}（如需一并删除请附加 --purge-data）`);
  } catch (err) {
    console.error(`卸载失败：${err.message}`);
    process.exitCode = 1;
  }
}
