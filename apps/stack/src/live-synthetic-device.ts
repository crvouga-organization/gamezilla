import type { HttpClient } from '@platform/http-client-shared/types';
import {
  DEVICE_ID_KEY,
  LAST_LOCAL_ACCOUNT_ID_KEY,
} from '@product/auth-shared/auth-storage-keys';
import { introduceSyntheticGuest } from '@product/auth-shared/synthetic-device';

export type SyntheticDevicePorts = {
  readonly http: HttpClient;
  readonly apiOrigin: string;
  readonly token: string;
  readonly evaluate: (script: string) => Promise<unknown>;
  readonly now: () => number;
  readonly sleep: (ms: number) => Promise<void>;
  readonly timeoutMs: number;
};

const POLL_MS = 250;

async function readStored(
  ports: SyntheticDevicePorts,
  key: string
): Promise<string | null> {
  const value = await ports.evaluate(`localStorage.getItem('${key}')`);
  return typeof value === 'string' && value.length > 0 ? value : null;
}

async function introduceThenMark(
  ports: SyntheticDevicePorts
): Promise<boolean> {
  const deviceId = await readStored(ports, DEVICE_ID_KEY);
  const userId = await readStored(ports, LAST_LOCAL_ACCOUNT_ID_KEY);
  if (deviceId === null || userId === null) return false;
  const outcome = await introduceSyntheticGuest({
    http: ports.http,
    apiOrigin: ports.apiOrigin,
    token: ports.token,
    deviceId,
    userId,
  });
  return outcome === 'marked';
}

export async function markLiveDeviceSynthetic(
  ports: SyntheticDevicePorts
): Promise<void> {
  const deadline = ports.now() + ports.timeoutMs;
  const polls = Math.ceil(ports.timeoutMs / POLL_MS) + 1;
  for (let poll = 0; poll < polls; poll++) {
    if (await introduceThenMark(ports)) return;
    if (ports.now() >= deadline) break;
    await ports.sleep(POLL_MS);
  }
  throw new Error(
    `the device's anonymous account was not bound within ${String(ports.timeoutMs)} ms, so it cannot be marked synthetic`
  );
}
