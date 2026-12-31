import {
  createSteadyEffect,
  createSteadySignal,
} from '@platform/clock-client/steady';
import type { MutationRegistry } from '@platform/sync-engine-shared/mutations-types';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import type { AppSyncEngine } from '@product/app-env-client/create-local-sync-engine';
import type { Accessor } from 'solid-js';

export type ReadySyncEngine = {
  readonly turnGames: TurnGames;
  readonly engine: AppSyncEngine;
  readonly registry?: MutationRegistry | undefined;
  readonly loadRegistry?: (() => Promise<MutationRegistry>) | undefined;
};

export type SyncEngineBootAttempt = {
  readonly ready: Promise<ReadySyncEngine>;
};

export type SyncEngineBootState =
  | { readonly phase: 'loading' }
  | { readonly phase: 'ready'; readonly ready: ReadySyncEngine }
  | { readonly phase: 'error'; readonly error: Error };

function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

function initialBootState(warm: ReadySyncEngine | null): SyncEngineBootState {
  return warm !== null ? { phase: 'ready', ready: warm } : { phase: 'loading' };
}

export function createSyncEngineBootState(args: {
  readonly boot: Accessor<SyncEngineBootAttempt | null>;
  readonly warm: Accessor<ReadySyncEngine | null>;
  readonly onError?: ((error: Error) => void) | undefined;
  readonly wasPutToSleep?: (() => boolean) | undefined;
}): Accessor<SyncEngineBootState> {
  const [state, setState] = createSteadySignal(
    () => ({ attempt: args.boot(), warm: args.warm() }),
    ({ warm }) => initialBootState(warm)
  );

  createSteadyEffect(
    () => ({ attempt: args.boot(), warm: args.warm() }),
    ({ attempt }) => {
      if (attempt === null) return undefined;
      let cancelled = false;
      void attempt.ready
        .then((ready) => {
          if (cancelled) return;
          setState({ phase: 'ready', ready });
        })
        .catch((error: unknown) => {
          if (cancelled || args.wasPutToSleep?.()) return;
          const err = toError(error);
          args.onError?.(err);
          setState({ phase: 'error', error: err });
        });
      return () => {
        cancelled = true;
      };
    }
  );

  return state;
}
