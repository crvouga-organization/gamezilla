import { beginExperience } from '@pkgs/observability-root-shared-ts/experience-metrics';
import {
  type GameCuePort,
  useGameCuePort,
} from '@pkgs/turn-game-client-ts/game-cue-port';
import { createEffect } from 'solid-js';

export type MatchedGameSeen = {
  readonly seeking: boolean;
  readonly waiting: boolean;
  readonly matched?: boolean | undefined;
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
    if (!seen.seeking || !seen.settled) return;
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
    if (searchingFrom === undefined || seen.gameId === null) return;
    if (seen.gameId === searchingFrom) return;
    if (pairing?.gameId !== seen.gameId) {
      pairing = {
        gameId: seen.gameId,
        finish: beginExperience('matched-game-ready'),
      };
      cues.play('match-found');
    }
    if (!seen.playable) return;
    pairing.finish(true);
    pairing = null;
    searchingFrom = undefined;
  };
}

export function useMatchedGameReady(seen: () => MatchedGameSeen): void {
  createEffect(seen, createMatchedGameReady(useGameCuePort()));
}
