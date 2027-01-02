import {
  type ClockContextValue,
  useClockContext,
} from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import type { Decision } from '@platform/policy-shared/decision';
import { ratedStartKey } from '@product/game-puzzle-shared/rated-start-key';
import {
  type Permissions,
  usePermissions,
} from '@product/permissions-client/use-permissions';
import { ACTION } from '@product/permissions-shared/permission-catalog';
import { type Accessor, createSignal, onCleanup, untrack } from 'solid-js';

export type RatedStartGate = {
  readonly isLoading: Accessor<boolean>;
  readonly denial: Accessor<Decision | null>;
  readonly dismiss: () => void;
  readonly start: (
    puzzleId: string,
    kind?: 'rated' | 'repeat'
  ) => Promise<boolean>;
};

export function useRatedStartGate(): RatedStartGate {
  return createRatedStartGate(usePermissions(), useClockContext());
}

function checkRatedStart(
  permissions: Pick<Permissions, 'can' | 'consume'>,
  now: number,
  puzzleId: string,
  kind: 'rated' | 'repeat'
): Promise<Decision> | Decision {
  const playDecision = permissions.can(ACTION.puzzlePlayStart);
  if (!playDecision.allowed) return playDecision;
  const solveDecision = permissions.can(ACTION.puzzleRatedSolve);
  if (
    kind === 'repeat' ||
    !solveDecision.allowed ||
    solveDecision.limit === undefined
  ) {
    return solveDecision;
  }
  return permissions.consume(
    ACTION.puzzleRatedSolve,
    ratedStartKey(puzzleId, now)
  );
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
    permissions.can(ACTION.puzzleRatedSolve).allowed &&
    permissions.can(ACTION.puzzlePlayStart).allowed;

  const clearRetry = (): void => {
    if (retryHandle !== null) timers.clearTimeout(retryHandle);
    retryHandle = null;
  };
  const retry = (): void => {
    clearRetry();
    setDenial(null);
  };
  onCleanup(clearRetry);

  createSteadyEffect(
    () => denial()?.clearWhenAllowed === true && isKnownAllowed(),
    (shouldClear) => {
      if (shouldClear) untrack(retry);
    }
  );

  const start: RatedStartGate['start'] = async (puzzleId, kind = 'rated') => {
    const decision = await checkRatedStart(
      permissions,
      clock.now(),
      puzzleId,
      kind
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
    dismiss: retry,
    start,
  };
}
