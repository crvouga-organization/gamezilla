import { createSteadyEffect } from '@platform/clock-client/steady';
import { useAppLifecycle } from '@platform/device-client/solid';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import {
  gameSides,
  type TurnGames,
} from '@platform/turn-game-shared/game-rules';
import { useSpaceSessionStatus } from '@platform/ui-semantic-client/semantic-session';
import { defaultMatchChoice } from '@product/game-matchmaking-shared/match-choice';
import {
  type CasualMatch,
  useQuickMatchVisit,
} from '@product/spaces-client/quick-match-visit';
import { useTurnGames } from '@product/turn-game-client/turn-games-context';
import { onCleanup, untrack } from 'solid-js';
import type { OptimisticMatchmaking } from './optimistic-matchmaking';
import type { useMultiplayerControls } from './use-multiplayer-controls';
import type { MultiplayerData } from './use-multiplayer-data';

type Controls = Pick<
  ReturnType<typeof useMultiplayerControls>,
  'begin' | 'loading' | 'returnInstead'
>;

function sameTerms(rules: TurnGames, match: CasualMatch): boolean {
  const { gameId, format } = match;
  const offer = rules.capability(gameId, 'matchmaking');
  if (!offer || gameSides(rules.byId(gameId)).length !== format.players)
    return false;
  const { pace } = format;
  if (pace === 'clock')
    return (
      offer.clockChoices === true &&
      defaultMatchChoice(offer) === offer.namespace + '5+0'
    );
  if (offer.clockChoices) return false;
  if (pace === 'real-time') return !offer.turnLimit;
  return offer.turnLimit?.seconds === pace.turnSeconds;
}

function idle(
  data: MultiplayerData,
  controls: Controls,
  optimistic: OptimisticMatchmaking
) {
  return (
    data.seeksForSpace() &&
    !controls.returnInstead() &&
    !optimistic.searchSession.hadActivity &&
    data.search()?.standing !== 'waiting' &&
    data.rawSearch()?.standing !== 'waiting' &&
    data.stored()?.outcome !== 'ongoing' &&
    data.current()?.outcome !== 'ongoing' &&
    !data.game()
  );
}

function matchesRoom(data: MultiplayerData, match: CasualMatch) {
  return data.gameId() === match.gameId && data.spaceId() === match.spaceId;
}

function waiting(data: MultiplayerData, controls: Controls) {
  return data.scopeLoading() || data.loading() || controls.loading();
}

function disconnected(
  status: ReturnType<ReturnType<typeof useSyncEngine>['status']>
) {
  return (
    !status.online ||
    status.upgradeRequired ||
    !!status.lastError ||
    (status.hasEverSynced && !status.hasSynced) ||
    (status.hasSynced && status.connection === 'disconnected')
  );
}

function useConnectedSearch(controls: Controls) {
  const lifecycle = useAppLifecycle();
  let pending: AbortController | undefined;
  onCleanup(() => pending?.abort());
  return async () => {
    if (!lifecycle.isOnline() || !lifecycle.isForeground()) return;
    pending?.abort();
    const request = new AbortController();
    pending = request;
    const stop = lifecycle.subscribe((event) => {
      if (event === 'offline' || event === 'background') request.abort();
    });
    try {
      await controls.begin(undefined, 'casual', request);
    } finally {
      stop();
      if (pending === request) pending = undefined;
    }
  };
}

export function useCasualMatch(
  data: MultiplayerData,
  controls: Controls,
  optimistic: OptimisticMatchmaking
) {
  const visit = useQuickMatchVisit();
  if (!visit) return undefined;
  const sync = useSyncEngine();
  const session = useSpaceSessionStatus();
  const rules = useTurnGames();
  const losesControl = (match: CasualMatch) =>
    !visit.active() ||
    data.myId() !== match.actorId ||
    (session?.readOnly && !session.checking);
  const decision = () => {
    const match = visit.ready();
    if (!match || !matchesRoom(data, match)) return;
    const status = sync.status();
    if (losesControl(match)) return { match, start: false };
    if (disconnected(status)) return { match, start: false, interrupted: true };
    if (!status.hasSynced || session?.checking || waiting(data, controls))
      return;
    const start = idle(data, controls, optimistic) && sameTerms(rules, match);
    return { match, start };
  };
  const start = useConnectedSearch(controls);
  const launch = async (match: CasualMatch) => {
    if (!(await visit.take(match))) return;
    await start().catch(() => undefined);
  };
  createSteadyEffect(decision, (answer) => {
    if (!answer) return;
    if (answer.start) void launch(answer.match);
    else
      visit.drop(answer.match, answer.interrupted ? 'interrupted' : undefined);
  });
  const cancel = () => {
    const match = untrack(visit.ready);
    if (match && untrack(() => matchesRoom(data, match))) visit.drop(match);
  };
  onCleanup(cancel);
  return cancel;
}
