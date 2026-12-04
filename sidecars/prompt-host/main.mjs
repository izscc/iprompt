import { readFileSync } from 'node:fs';
import { installationPaths } from '../../lib/paths.mjs';
import { createIPromptStore } from '../../lib/store.mjs';
import { startNativeHost } from '../../lib/native-host.mjs';
import { startSidecarWebUi } from '../../lib/sidecar-ui.mjs';

const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
const version = pkg.version || '1.0.0';
const paths = installationPaths();
const store = createIPromptStore(paths.data, { seedStarters: true });

const host = startNativeHost({
  store,
  version
});

const closeWebUi = await startSidecarWebUi({
  version,
  getStatus: () => host.health(),
  onOpenWorkbench: tab => host.openWorkbench(tab),
  onUpdateSettings: patch => {
    const next = store.updateSettings(patch);
    host.broadcastSnapshot();
    return next;
  }
}).catch(() => async () => {});

async function shutdown() {
  await host.stop().catch(() => {});
  await closeWebUi().catch(() => {});
  process.exit(0);
}

process.on('SIGINT', () => { void shutdown(); });
process.on('SIGTERM', () => { void shutdown(); });
