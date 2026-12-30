// @io-wall-ok filesystem random
import {
  closeSync,
  openSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import {
  isLocked,
  LOCK_ATTEMPTS,
  LOCK_RETRY_MS,
  sleepSync,
} from './lock-retry.ts';

export const RENAME_ATTEMPTS = LOCK_ATTEMPTS;

export type RenamePorts = {
  readonly rename: (from: string, to: string) => void;
  readonly sleep: (ms: number) => void;
};

const WALL_PORTS: RenamePorts = { rename: renameSync, sleep: sleepSync };

export function renameReplacing(
  from: string,
  to: string,
  ports: RenamePorts = WALL_PORTS
): void {
  for (let attempt = 1; attempt <= RENAME_ATTEMPTS; attempt++) {
    try {
      ports.rename(from, to);
      return;
    } catch (error) {
      if (!isLocked(error) || attempt === RENAME_ATTEMPTS) throw error;
      ports.sleep(LOCK_RETRY_MS);
    }
  }
}

export function replacePrivateTextFile(
  destination: string,
  body: string
): void {
  const tmp = `${destination}.${crypto.randomUUID()}.tmp`;
  const fd = openSync(tmp, 'wx', 0o600);
  try {
    try {
      writeFileSync(fd, body, 'utf8');
    } finally {
      closeSync(fd);
    }
    renameReplacing(tmp, destination);
  } finally {
    rmSync(tmp, { force: true });
  }
}
