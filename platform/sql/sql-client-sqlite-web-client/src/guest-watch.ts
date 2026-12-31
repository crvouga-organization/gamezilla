import type { TabLocks } from '@platform/browser-shared/tab-locks';
import type { Timers } from '@platform/clock-shared/types';
import type {
  RpcRequest,
  RpcResponse,
} from '@platform/sql-client-sqlite-web-shared/rpc';
import {
  LAST_LETTERS_MS,
  responseTxId,
} from '@platform/sql-client-sqlite-web-shared/rpc';
import type { OwnerRuntime } from './owner-runtime';

type Guest = { txId: string };

export type GuestWatch = {
  readonly answered: (request: RpcRequest, response: RpcResponse) => void;
  readonly stop: () => void;
};

export function createGuestWatch({
  locks,
  timers,
  runtime,
}: {
  readonly locks: TabLocks | null;
  readonly timers: Timers;
  readonly runtime: Pick<OwnerRuntime, 'dbName' | 'handleRequest'>;
}): GuestWatch {
  const guests = new Map<string, Guest>();
  const watching = new AbortController();
  const { signal } = watching;
  const endLastTransaction = (liveness: string, { txId }: Guest): void => {
    if (signal.aborted) return;
    guests.delete(liveness);
    void runtime.handleRequest({
      id: `gone_${txId}`,
      dbName: runtime.dbName,
      op: 'rollbackTx',
      payload: { txId },
    });
  };
  const watch = (liveness: string, guest: Guest): void => {
    guests.set(liveness, guest);
    locks
      ?.hold(liveness, { signal }, () => {
        timers.setTimeout(
          () => endLastTransaction(liveness, guest),
          LAST_LETTERS_MS
        );
      })
      .catch(() => undefined);
  };
  return {
    answered: ({ liveness }, response) => {
      const txId = responseTxId(response);
      if (liveness === undefined || txId === undefined) return;
      const guest = guests.get(liveness);
      if (guest === undefined) watch(liveness, { txId });
      else guest.txId = txId;
    },
    stop: () => watching.abort(),
  };
}
