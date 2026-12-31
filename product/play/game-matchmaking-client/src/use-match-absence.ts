import type { SimulationExecution } from '@platform/turn-game-shared/simulation-execution';
import { canWinByClaim } from '@product/game-matchmaking-shared/game-decisions';
import {
  type MultiplayerGame,
  otherPerson,
} from '@product/game-matchmaking-shared/game-state';
import {
  awayClaimAtMs,
  type MatchPresence,
} from '@product/game-matchmaking-shared/match-presence';
import {
  multiplayerSideOf,
  multiplayerSides,
} from '@product/game-matchmaking-shared/multiplayer-roster';
import {
  createServerTimedValue,
  useServerAheadMs,
} from '@product/game-session-client/server-time';
import {
  simulationAbsenceWinner,
  simulationAwaitsAbsence,
} from '@product/game-session-shared/simulation-absence';
import type { Absence } from '@product/game-ui-client/return-to-game';
import { useTurnGames } from '@product/turn-game-client/turn-games-context';
import { type Accessor, createMemo } from 'solid-js';
import type { MatchAbsence } from './multiplayer-game-view';
import { useShownName } from './use-shown-name';

type Watched = {
  readonly game: Accessor<MultiplayerGame | null>;
  readonly myId: Accessor<string>;
  readonly presence: Accessor<MatchPresence>;
  readonly execution: Accessor<SimulationExecution | undefined>;
  readonly offlineSince: Accessor<number | null>;
};

type Wait = Omit<Absence, 'name'> & {
  readonly at: number;
};

function forfeitWait(watched: Watched, game: MultiplayerGame): Wait | null {
  const execution = watched.execution();
  if (watched.offlineSince() !== null || !simulationAwaitsAbsence(execution))
    return null;
  const stays = simulationAbsenceWinner(
    multiplayerSides(game),
    execution.missing
  );
  return stays === null || stays !== multiplayerSideOf(game, watched.myId())
    ? null
    : {
        who: 'opponent',
        brings: 'forfeit',
        at: execution.expiresAt,
      };
}

function claimWait(
  watched: Watched,
  game: MultiplayerGame,
  rules: ReturnType<typeof useTurnGames>
): Wait | null {
  const me = watched.myId();
  const offlineSince = watched.offlineSince();
  const who = offlineSince === null ? 'opponent' : 'viewer';
  const waiting = who === 'opponent' ? me : otherPerson(game, me);
  const known = watched.presence();
  const presence =
    offlineSince === null
      ? known
      : {
          [waiting]: known[waiting] ?? { here: true, since: offlineSince },
          [me]: { ...known[me], here: false, since: offlineSince },
        };
  const at = awayClaimAtMs(game, waiting, presence);
  if (at === null) return null;
  return {
    who,
    brings: canWinByClaim(game, waiting, rules) ? 'either' : 'draw',
    at,
  };
}

export function useMatchAbsence(
  watched: Watched
): Accessor<MatchAbsence | null> {
  const rules = useTurnGames();
  const ahead = useServerAheadMs();
  const name = useShownName(() => {
    const game = watched.game();
    return game === null ? '' : otherPerson(game, watched.myId());
  });
  const wait = createMemo((): Wait | null => {
    const game = watched.game();
    if (
      game === null ||
      game.outcome !== 'ongoing' ||
      multiplayerSideOf(game, watched.myId()) === null
    )
      return null;
    return forfeitWait(watched, game) ?? claimWait(watched, game, rules);
  });
  const due = createServerTimedValue(
    (now) => {
      const held = wait();
      return held !== null && now >= held.at;
    },
    (ready) => (ready ? null : (wait()?.at ?? null))
  );
  return createMemo((): MatchAbsence | null => {
    const held = wait();
    if (held === null) return null;
    const { who, brings, at } = held;
    return {
      who,
      brings,
      name: name(),
      deadline: at - ahead(),
      due: due(),
    };
  });
}
