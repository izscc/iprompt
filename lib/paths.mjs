import { homedir } from 'node:os';
import { join, posix, resolve, win32 } from 'node:path';

export const PLUGIN_ID = 'agy-iprompt';

export function antigravityUserDataDir({
  platform = process.platform,
  env = process.env,
  home = homedir()
} = {}) {
  if (env.ANTIGRAVITY_USER_DATA_DIR) return env.ANTIGRAVITY_USER_DATA_DIR;
  const pathImpl = platform === 'win32' ? win32 : posix;
  if (platform === 'win32') {
    return pathImpl.join(env.APPDATA || pathImpl.join(home, 'AppData', 'Roaming'), 'Antigravity');
  }
  if (platform === 'darwin') {
    return pathImpl.join(home, 'Library', 'Application Support', 'Antigravity');
  }
  return pathImpl.join(env.XDG_CONFIG_HOME || pathImpl.join(home, '.config'), 'Antigravity');
}

export function devToolsPortFile(options = {}) {
  const env = options.env || process.env;
  if (options.portFile) return options.portFile;
  if (env.ANTIGRAVITY_CDP_PORT_FILE) return env.ANTIGRAVITY_CDP_PORT_FILE;
  if (env.AGY_BROWSER_ACTIVE_PORT_FILE) return env.AGY_BROWSER_ACTIVE_PORT_FILE;
  const platform = options.platform || process.platform;
  const pathImpl = platform === 'win32' ? win32 : posix;
  return pathImpl.join(antigravityUserDataDir(options), 'DevToolsActivePort');
}

export function installationPaths(home = homedir()) {
  const resolvedHome = resolve(home);
  const root = join(resolvedHome, '.gemini');
  return {
    home: resolvedHome,
    root,
    config: join(root, 'config', 'config.json'),
    installed: join(root, 'config', 'plugins', PLUGIN_ID),
    data: join(root, 'antigravity', 'plugin_data', PLUGIN_ID),
    sidecarData: join(root, 'antigravity', 'sidecar_data', PLUGIN_ID)
  };
}
