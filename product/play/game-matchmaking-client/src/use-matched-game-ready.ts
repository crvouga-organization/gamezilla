import { createSteadyEffect } from '@platform/clock-client/steady';
import { beginExperience } from '@platform/observability-shared/experience-metrics';
import {
  type GameCuePort,
  useGameCuePort,
} from '@product/turn-game-client/game-cue-port';
import { onCleanup } from 'solid-js';
import type { useMultiplayerData } from './use-multiplayer-data';

export type MatchedGameSeen = {
  readonly seeking: boolean;
  readonly waiting: boolean;
  readonly matched?: boolean | undefined;
  readonly matchId?: string | null | undefined;
  readonly settled: boolean;
  readonly gameId: string | null;
  readonly playable: boolean;
};

function stoppedWithoutMatch(
  seen: MatchedGameSeen,
  searchingFrom: string | null | undefined
): boolean {
  return (
    !seen.waiting &&
    seen.matched !== true &&
    (seen.gameId === null || seen.gameId === searchingFrom)
  );
}

function createSearchHeard(
  cues: GameCuePort
): (seen: MatchedGameSeen, searchingFrom: string | null | undefined) => void {
  let waiting: boolean | null = null;
  return (seen, searchingFrom) => {
    if (!seen.settled) return;
    if (!seen.seeking) {
      if (waiting && !seen.matched && !seen.gameId) cues.play('search-stopped');
      waiting = null;
      return;
    }
    if (waiting === false && seen.waiting) cues.play('searching');
    else if (waiting === true && stoppedWithoutMatch(seen, searchingFrom))
      cues.play('search-stopped');
    waiting = seen.waiting;
  };
}

function nextSearchingFrom(
  current: string | null | undefined,
  wasWaiting: boolean,
  seen: MatchedGameSeen
): string | null | undefined {
  if (!seen.seeking || !seen.waiting) return current;
  return current === undefined || !wasWaiting ? seen.gameId : current;
}

function expectedGameId(
  seen: MatchedGameSeen,
  pending: string | undefined
): string | null {
  const assigned = seen.matched ? seen.matchId : null;
  return assigned ?? pending ?? seen.gameId;
}

export function createMatchedGameReady(
  cues: GameCuePort
): (seen: MatchedGameSeen) => void {
  let searchingFrom: string | null | undefined;
  let wasWaiting = false;
  const searchHeard = createSearchHeard(cues);
  let pairing: {
    readonly gameId: string;
    readonly finish: (ok: boolean) => void;
  } | null = null;
  return (seen) => {
    searchingFrom = nextSearchingFrom(searchingFrom, wasWaiting, seen);
    wasWaiting = seen.seeking && seen.waiting;
    searchHeard(seen, searchingFrom);
    if (!seen.seeking) return;
    if (searchingFrom === undefined) return;
    const gameId = expectedGameId(seen, pairing?.gameId);
    if (gameId === null || gameId === searchingFrom) return;
    if (pairing?.gameId !== gameId) {
      pairing?.finish(false);
      pairing = {
        gameId,
        finish: beginExperience('matched-game-ready'),
      };
      cues.play('match-found');
    }
    if (!seen.playable || seen.gameId !== gameId) return;
    pairing.finish(true);
    pairing = null;
    searchingFrom = undefined;
  };
}

function useMatchedGameReady(seen: () => MatchedGameSeen): void {
  const observe = createMatchedGameReady(useGameCuePort());
  createSteadyEffect(seen, observe);
  onCleanup(() =>
    observe({
      seeking: false,
      settled: true,
      waiting: false,
      playable: false,
      gameId: null,
    })
  );
}

export function useBoardReadiness(
  data: ReturnType<typeof useMultiplayerData>,
  boardPending: () => boolean
) {
  useMatchedGameReady(() => {
    const gameId = data.stored()?.id ?? null;
    return {
      seeking: data.seeksForSpace(),
      waiting: data.search()?.standing === 'waiting',
      matched: data.search()?.standing === 'matched',
      matchId: data.search()?.match_id,
      settled: !data.scopeLoading() && !data.loading(),
      gameId,
      playable:
        gameId !== null && data.game()?.id === gameId && !boardPending(),
    };
  });
}
