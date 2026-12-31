import type { Clock } from '@platform/clock-shared/types';
import type { Message, MessageTag } from '@platform/message-shared/message';
import type { ObjectStore } from '@platform/object-store-shared/interface';
import type { SqlClient, SqlTx } from '@platform/sql-client-shared/interface';
import type { CreateId } from '@platform/uuid-shared/create-id';

export type OutboxSendCtx = {
  readonly tx: SqlTx;
  readonly env: {
    readonly now: () => Date;
    readonly createId: () => string;
    readonly serverNow?: () => Date;
  };
};

export type OutboxPrepareCtx = {
  readonly eventId?: string;
  readonly db: SqlClient;
  readonly clock: Clock;
  readonly createId: CreateId;
  readonly objectStore?: ObjectStore;
};

export type OutboxConsumerCtx = {
  readonly eventId?: string;
  readonly tx: SqlTx;
  readonly clock: Clock;
  readonly createId: CreateId;
  readonly objectStore?: ObjectStore;
};

export type OutboxRetryPolicy = {
  readonly maxAttempts: number;
  readonly backoffMs: readonly number[];
};

export const DEFAULT_OUTBOX_RETRY_POLICY: OutboxRetryPolicy = {
  maxAttempts: 8,
  backoffMs: [1_000, 5_000, 15_000, 60_000, 300_000],
};

export type OutboxAfterCommit = (db: Pick<SqlTx, 'query'>) => Promise<void>;

export type OutboxConsumerResult = {
  readonly notifyUserIds?: readonly string[];
  readonly afterCommit?: OutboxAfterCommit;
};

export type OutboxHandlerResult = void | OutboxConsumerResult;

export type OutboxPreparedHandler = (
  ctx: OutboxConsumerCtx
) => Promise<OutboxHandlerResult>;

export type OutboxConsumerDef<P = unknown> = {
  readonly id: string;
  readonly delivery?: 'background' | 'unshared';
  readonly on: MessageTag<P>;
  readonly retryPolicy?: OutboxRetryPolicy;
  readonly recurEveryMs?: number;
  readonly erases?: readonly string[];
  readonly writesNothing?: true;
  readonly unordered?: true;
  readonly prepareAndBind?: (
    ctx: OutboxPrepareCtx,
    payload: unknown
  ) => Promise<OutboxPreparedHandler>;
  readonly handler: (
    ctx: OutboxConsumerCtx,
    payload: P
  ) => Promise<OutboxHandlerResult>;
};

export type OutboxSendInput = {
  readonly id: string;
  readonly message: Message;
  readonly availableAt?: Date;
};
