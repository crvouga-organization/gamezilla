import type { HttpClient } from '@platform/http-client-shared/types';
import { ensureAnonAuth } from './ensure-anon-auth-fetch';

export const SYNTHETIC_DEVICE_PATH = '/identity/anon/synthetic';
export const SYNTHETIC_MONITOR_TOKEN_HEADER = 'x-synthetic-monitor-token';

export type MarkSyntheticDeviceArgs = {
  readonly http: HttpClient;
  readonly apiOrigin: string;
  readonly token: string;
  readonly deviceId: string;
};

export async function markSyntheticDevice(
  args: MarkSyntheticDeviceArgs
): Promise<'marked' | 'unbound'> {
  const origin = args.apiOrigin.replace(/\/$/, '');
  const res = await args.http.fetch(`${origin}/api${SYNTHETIC_DEVICE_PATH}`, {
    method: 'POST',
    headers: {
      [SYNTHETIC_MONITOR_TOKEN_HEADER]: args.token,
      'x-anon-id': args.deviceId,
    },
  });
  if (res.status === 409) return 'unbound';
  if (!res.ok)
    throw new Error(
      `marking the device synthetic was refused: HTTP ${String(res.status)}`
    );
  return 'marked';
}

export async function introduceSyntheticGuest(
  args: MarkSyntheticDeviceArgs & { readonly userId: string }
): Promise<'marked' | 'unbound'> {
  await ensureAnonAuth({
    apiUrl: args.apiOrigin,
    deviceId: args.deviceId,
    userId: args.userId,
    fetchFn: args.http.fetch,
  });
  return markSyntheticDevice(args);
}
