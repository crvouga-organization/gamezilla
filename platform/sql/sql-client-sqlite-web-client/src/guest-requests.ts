import { belongsToTransaction } from '@platform/sql-client-sqlite-web-shared/next-owner';
import type {
  RpcRequest,
  RpcResponse,
} from '@platform/sql-client-sqlite-web-shared/rpc';
import {
  isLeaderLostError,
  rehydrateError,
} from '@platform/sql-client-sqlite-web-shared/rpc';
import type { OwnerRuntime } from './owner-runtime';

export type GuestRequests = {
  readonly serve: (
    request: RpcRequest,
    answer: (response: RpcResponse) => void
  ) => Promise<void>;
  readonly turnAway: () => void;
  readonly finish: () => Promise<void>;
  readonly unsettled: () => readonly string[];
};

type Accepted = {
  readonly work: Promise<void>;
  readonly state: { isBegun: boolean };
};

const MOST_ROUNDS = 1_000_000;

const isOwnerGone = (response: RpcResponse): boolean =>
  !response.ok && isLeaderLostError(rehydrateError(response.error));

export function createGuestRequests(
  runtime: Pick<OwnerRuntime, 'handleRequest' | 'settled'>
): GuestRequests {
  const accepted = new Map<string, Accepted>();
  const door = { isOpen: true };
  const turnAway = (): void => {
    door.isOpen = false;
  };
  return {
    turnAway,
    serve: async (request, answer) => {
      if (!door.isOpen && !belongsToTransaction(request.op)) return;
      const state = { isBegun: request.op !== 'run' };
      const begin = (): void => {
        state.isBegun = true;
      };
      const work = runtime.handleRequest(request, begin).then((response) => {
        accepted.delete(request.id);
        if (state.isBegun || !isOwnerGone(response)) answer(response);
      });
      accepted.set(request.id, { work, state });
      await work;
    },
    finish: async () => {
      turnAway();
      for (let round = 0; round < MOST_ROUNDS; round += 1) {
        await Promise.allSettled([...accepted.values()].map((one) => one.work));
        await runtime.settled();
        if (accepted.size === 0) return;
      }
    },
    unsettled: () =>
      [...accepted].flatMap(([id, { state }]) => (state.isBegun ? [id] : [])),
  };
}
