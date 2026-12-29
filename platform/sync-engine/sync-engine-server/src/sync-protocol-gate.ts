import type { AuthErrorBody } from '@platform/sync-engine-shared/v2';
import {
  SYNC_PROTOCOL_HEADER,
  SYNC_PROTOCOL_PARAM,
  SYNC_PROTOCOL_VERSION,
} from '@platform/sync-engine-shared/v2';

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
