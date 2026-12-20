import { ratedStartKey } from '@libs/game-puzzle-shared-ts/rated-start-key';
import {
  type Permissions,
  usePermissions,
} from '@libs/permissions-client-ts/use-permissions';
import { ACTION } from '@libs/permissions-shared-ts/permission-catalog';
import {
  type ClockContextValue,
  useClockContext,
} from '@pkgs/clock-client-ts/solid';
import type { Decision } from '@pkgs/permissions-shared-ts/decision';
import {
  type Accessor,
  createEffect,
  createSignal,
  onCleanup,
  untrack,
} from 'solid-js';

export type RatedStartGate = {
  readonly isLoading: Accessor<boolean>;
  readonly denial: Accessor<Decision | null>;
  readonly start: (
    puzzleId: string,
    kind?: 'rated' | 'repeat'
  ) => Promise<boolean>;
};

export function useRatedStartGate(): RatedStartGate {
  return createRatedStartGate(usePermissions(), useClockContext());
}

export function createRatedStartGate(
  permissions: Pick<Permissions, 'isLoading' | 'can' | 'consume'>,
  { clock, timers }: ClockContextValue
): RatedStartGate {
  const [denial, setDenial] = createSignal<{
    decision: Decision;
    clearWhenAllowed: boolean;
  } | null>(null);
  let retryHandle: unknown = null;

  const isKnownAllowed = (): boolean =>
    !permissions.isLoading() &&
    permissions.can(ACTION.puzzleRatedSolve).allowed;

  const clearRetry = (): void => {
    if (retryHandle !== null) timers.clearTimeout(retryHandle);
    retryHandle = null;
  };
  const retry = (): void => {
    clearRetry();
    setDenial(null);
  };
  onCleanup(clearRetry);

  createEffect(
    () => denial()?.clearWhenAllowed === true && isKnownAllowed(),
    (shouldClear) => {
      if (shouldClear) untrack(retry);
    }
  );

  const start: RatedStartGate['start'] = async (puzzleId, kind = 'rated') => {
    const decision =
      kind === 'repeat'
        ? permissions.can(ACTION.puzzleRatedSolve)
        : await permissions.consume(
            ACTION.puzzleRatedSolve,
            ratedStartKey(puzzleId, clock.now())
          );
    if (decision.allowed) {
      retry();
      return true;
    }
    clearRetry();
    setDenial({ decision, clearWhenAllowed: !isKnownAllowed() });
    if (decision.resetsAtMs !== undefined) {
      retryHandle = timers.setTimeout(
        retry,
        Math.max(0, decision.resetsAtMs - clock.now())
      );
    }
    return false;
  };

  return {
    isLoading: permissions.isLoading,
    denial: () => denial()?.decision ?? null,
    start,
  };
}
