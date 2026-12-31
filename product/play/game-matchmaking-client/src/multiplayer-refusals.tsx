import { t } from '@lingui/core/macro';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { type Decision, isDecision } from '@platform/policy-shared/decision';
import type {
  MutateResult,
  MutationFailure,
} from '@platform/sync-engine-shared/mutations-types';
import { createSignal } from 'solid-js';
import type { MultiplayerData } from './use-multiplayer-data';

const REFUSED = 'Multiplayer game could not accept that command.';
type Context = Pick<
  MultiplayerData,
  'gameId' | 'game' | 'rawSearch' | 'search'
>;

function decisionOf(
  failure: MutationFailure | undefined
): Decision | undefined {
  const decision: unknown = failure?.meta?.['decision'];
  return isDecision(decision) ? decision : undefined;
}

type SearchAction = 'begin' | 'stop';

function reachedGoal(data: Context, action: SearchAction, clock?: string) {
  if (data.game()?.outcome === 'ongoing') return true;
  const row = data.search();
  if (row?.standing !== 'waiting') return action === 'stop';
  return (
    action === 'begin' && (clock === undefined || row.time_control === clock)
  );
}

function createAcceptRefusal(
  data: Context,
  refresh: () => Promise<void>,
  setters: {
    readonly setDenial: (decision: Decision | null) => void;
    readonly setError: (message: string | null) => void;
  }
) {
  return async (
    result: MutateResult,
    gameId = data.gameId()
  ): Promise<void> => {
    if (result.ok) {
      if (gameId !== data.gameId()) return;
      setters.setError(null);
      setters.setDenial(null);
      return;
    }
    const failure = result.failures[0];
    if (
      failure?.code === 'CHESS_NO_SEARCH' ||
      failure?.code === 'CHESS_ALREADY_LOOKING'
    )
      await refresh();
    const message = failure?.message ?? REFUSED;
    if (gameId !== data.gameId()) throw new Error(message);
    const decision = decisionOf(failure);
    if (decision !== undefined) setters.setDenial(decision);
    else setters.setError(message);
    throw new Error(message);
  };
}

export function createMultiplayerRefusals(
  data: Context,
  refresh: () => Promise<void>,
  allowed: () => boolean
) {
  const [denial, setDenial] = createSignal<Decision | null>(null);
  const [error, setError] = createSignal<string | null>(null);
  const accept = createAcceptRefusal(data, refresh, { setDenial, setError });
  const clearError = () => setError(null);
  const clearDenial = () => setDenial(null);
  const reportError = (message: string, gameId = data.gameId()) => {
    if (gameId !== data.gameId()) return;
    setError(message);
  };
  useRefusalReset(data, { clearError, clearDenial }, allowed);
  async function search(
    action: SearchAction,
    run: () => Promise<void>,
    clock?: string
  ) {
    const gameId = data.gameId();
    clearError();
    try {
      await run();
    } catch (cause) {
      if (gameId !== data.gameId()) throw cause;
      if (reachedGoal(data, action, clock)) clearError();
      else if (!denial() && !error())
        setError(
          t`Couldn’t confirm the search. Check your connection and try again.`
        );
      throw cause;
    }
  }
  return {
    search,
    denial,
    setDenial,
    clearDenial,
    error,
    clearError,
    reportError,
    accept,
  };
}

function useRefusalReset(
  data: Context,
  refusals: { clearError: () => void; clearDenial: () => void },
  allowed: () => boolean
): void {
  let prevContext: string | undefined;
  let prevAllowed: boolean | undefined;
  createSteadyEffect(
    () =>
      [
        `${data.gameId()}|${data.game()?.id ?? ''}|${data.game()?.outcome ?? ''}|${data.rawSearch()?.search_id ?? ''}|${data.rawSearch()?.standing ?? ''}`,
        allowed(),
      ] as const,
    ([context, nowAllowed]) => {
      if (prevContext !== undefined && context !== prevContext) {
        refusals.clearError();
        refusals.clearDenial();
      } else if (prevAllowed === false && nowAllowed) {
        refusals.clearDenial();
      }
      prevContext = context;
      prevAllowed = nowAllowed;
    }
  );
}
