import { AsyncLocalStorage } from '@platform/async-local-shared/async-local-storage';
import type { PendingEventRow } from './delivery-claim';
import type { OutboxPreparedHandler } from './types';

export type RememberedOutboxEvent = {
  readonly id: string;
  readonly type: string;
  readonly payload: unknown;
  readonly payloadJson: string;
  readonly causationId: string | null;
  readonly availableAtMs: number;
};

export type EarlyPassOnResult =
  | {
      readonly ok: true;
      readonly event: PendingEventRow;
      readonly runBound: OutboxPreparedHandler;
    }
  | { readonly ok: false; readonly error: unknown };

type RememberedJournal = {
  readonly events: Map<string, RememberedOutboxEvent>;
  readonly inflight: Map<string, Promise<EarlyPassOnResult | undefined>>;
};

const remembered = new AsyncLocalStorage<RememberedJournal>();

export function withRememberedOutboxEvents<T>(
  run: () => Promise<T>
): Promise<T> {
  return remembered.run({ events: new Map(), inflight: new Map() }, run);
}

export function rememberOutboxEvent(event: RememberedOutboxEvent): void {
  remembered.getStore()?.events.set(event.id, event);
}

export function rememberedOutboxJournal(): RememberedJournal | undefined {
  return remembered.getStore();
}
