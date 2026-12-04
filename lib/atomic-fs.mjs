import { copyFileSync, existsSync, mkdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';

export function atomicWriteFile(filePath, content, { mode = 0o600 } = {}) {
  const dir = dirname(filePath);
  mkdirSync(dir, { recursive: true });
  const temp = join(dir, `.iprompt-${randomUUID()}.tmp`);
  try {
    writeFileSync(temp, content, { mode });
    renameSync(temp, filePath);
  } finally {
    try {
      if (existsSync(temp)) unlinkSync(temp);
    } catch {}
  }
}

export function atomicWriteJson(filePath, value, options) {
  atomicWriteFile(filePath, JSON.stringify(value, null, 2) + '\n', options);
}

export function createFileBackup(filePath, backupDir, tag = 'backup') {
  if (!existsSync(filePath)) return null;
  mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const safeBase = basename(filePath, '.json');
  const dest = join(backupDir, `${safeBase}-${tag}-${stamp}.json`);
  copyFileSync(filePath, dest);
  return dest;
}
