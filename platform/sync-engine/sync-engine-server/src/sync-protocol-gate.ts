import {
  type AuthErrorBody,
  PAYLOAD_TOO_LARGE,
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_PARAM,
  SYNC_PROTOCOL_VERSION,
} from '@platform/sync-engine-shared/v2';
import { bodyLimit } from 'hono/body-limit';

export function assertSyncProtocol(request: Request): AuthErrorBody | null {
  const header = request.headers.get(SYNC_PROTOCOL_HEADER);
  const version = header !== null ? Number(header) : NaN;
  if (version === SYNC_PROTOCOL_VERSION) return null;
  return { error: 'auth', reason: 'upgrade_required' };
}

export function isOutdatedLink(address: string): boolean {
  const version = new URL(address).searchParams.get(SYNC_PROTOCOL_PARAM);
  return version !== null && Number(version) !== SYNC_PROTOCOL_VERSION;
}

export function syncBodyCap(maxBytes: number) {
  return bodyLimit({
    maxSize: maxBytes,
    onError: (c) => c.json({ error: PAYLOAD_TOO_LARGE, maxBytes }, 413),
  });
}
