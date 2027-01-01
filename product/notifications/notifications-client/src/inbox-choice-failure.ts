import { assert } from '@platform/assert-shared/singleton';
import type { Notification } from '@product/notifications-shared/notification';

export type InboxChoiceFailure = 'connection-missing' | 'refused' | 'failed';
export type InboxItemChoice = 'archive' | 'read' | 'mute' | 'unmute';

export type InboxItemFailure = {
  readonly item: Notification;
  readonly choice: InboxItemChoice;
  readonly reason: InboxChoiceFailure;
  readonly retry: () => Promise<void>;
};

export function sameItem(current: Notification, original: Notification) {
  return (
    current.id === original.id &&
    current.sourceId === original.sourceId &&
    current.sourceNamespace === original.sourceNamespace &&
    current.sourceType === original.sourceType &&
    current.createdAt === original.createdAt
  );
}

export function stillOffered(
  current: Notification | undefined,
  original: Notification,
  choice: InboxItemChoice
): boolean {
  if (!current || !current.isActive || current.isDismissed) return false;
  if (!sameItem(current, original)) return false;
  if (choice === 'archive') return !current.isArchived;
  if (choice === 'read') return current.isUnread;
  return Boolean(current.pushMuted) === (choice === 'unmute');
}

const OFFLINE_REFUSAL_CODE = 'OFFLINE';

export class InboxChoiceRefused extends Error {
  readonly code: string;

  constructor(code: string, message: string, options?: ErrorOptions) {
    assert.string(code, 'refusal code must be a string');
    assert.string(message, 'refusal message must be a string');
    super(message, options);
    this.name = 'InboxChoiceRefused';
    this.code = code;
  }
}

export function inboxConnectionLost(cause: unknown): InboxChoiceRefused {
  return new InboxChoiceRefused(
    OFFLINE_REFUSAL_CODE,
    'The connection was lost while answering an inbox item.',
    { cause }
  );
}

export function inboxChoiceFailure(
  error: unknown,
  online?: () => boolean
): InboxChoiceFailure {
  if (error instanceof InboxChoiceRefused)
    return error.code === OFFLINE_REFUSAL_CODE
      ? 'connection-missing'
      : 'refused';
  return online?.() === false ? 'connection-missing' : 'failed';
}
