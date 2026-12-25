import {
  createMessageNamespace,
  isPlainRecord,
} from '@platform/message-shared/message';
import { GAME_PLATFORM_NAMESPACE } from './durable-names';

const messages = createMessageNamespace(GAME_PLATFORM_NAMESPACE, 'outbox');

function isWaitingOwner(value: unknown): value is { readonly ownerId: string } {
  return (
    isPlainRecord(value) &&
    typeof value['ownerId'] === 'string' &&
    value['ownerId'].length > 0
  );
}

export const OpponentRequested = messages('opponent-requested', isWaitingOwner);

export const OpponentRetryDue = messages('opponent-retry-due', isWaitingOwner);
