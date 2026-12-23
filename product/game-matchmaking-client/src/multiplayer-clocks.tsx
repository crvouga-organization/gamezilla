import type {
  MultiplayerGame,
  MultiplayerSide,
} from '@product/game-matchmaking-shared/game-state';
import {
  matchTurnLimit,
  standInSides,
  turnDueMs,
} from '@product/game-matchmaking-shared/match-turn-limit';
import {
  clockLeftMs,
  clockLowOnTime,
  clockRunning,
  sideToMove,
} from '@product/game-matchmaking-shared/multiplayer-clock';
import { multiplayerOwner } from '@product/game-matchmaking-shared/multiplayer-roster';
import { isDailyTimeControl } from '@product/game-matchmaking-shared/time-control';
import { createServerTimedValue } from '@product/game-session-client/server-time';
import { t } from '@lingui/core/macro';
import { TimeLeft } from '@platform/game-ui-client/participants';
import { useTurnGames } from '@platform/turn-game-client/turn-games-context';
import { useGameSideLabel } from '@platform/turn-game-client/use-game-side-label';
import type { MatchTurnLimit } from '@platform/turn-game-shared/game-rules';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import {
  clockLabel,
  dailyClockParts,
  dailyClockStepMs,
  liveClockLabel,
  liveClockStepMs,
} from './multiplayer-format';
import { daysText, hoursText, minutesText } from './multiplayer-time-left';
import { TURN_LOW_MS, turnLeftMs } from './turn-time-left';
import { useOfflineSince } from './use-offline-since';

function dailyClockLabel(ms: number): string {
  const parts = dailyClockParts(ms);
  if (parts.unit === 'seconds') return clockLabel(parts.ms);
  if (parts.unit === 'hours') return t`${parts.hours}h ${parts.minutes}m`;
  return parts.hours === 0
    ? t`${parts.days}d`
    : t`${parts.days}d ${parts.hours}h`;
}

function dailyClockSpoken(ms: number): string {
  const parts = dailyClockParts(ms);
  if (parts.unit === 'seconds') return clockLabel(parts.ms);
  if (parts.unit === 'hours')
    return `${hoursText(parts.hours)} ${minutesText(parts.minutes)}`;
  return parts.hours === 0
    ? daysText(parts.days)
    : `${daysText(parts.days)} ${hoursText(parts.hours)}`;
}

type SeatClockProps = {
  readonly game: MultiplayerGame;
  readonly side: MultiplayerSide;
  /** No connection: the clock reads quiet, never the running highlight. */
  readonly disconnected?: boolean | undefined;
};

function TurnClock(
  props: SeatClockProps & { readonly limit: MatchTurnLimit }
): JSX.Element {
  const gameSideLabel = useGameSideLabel();
  const offlineSince = useOfflineSince();
  const deciding = () =>
    turnDueMs(props.game) !== null &&
    multiplayerOwner(props.game, props.side) === props.game.turn &&
    !standInSides(props.game).includes(props.side);
  const left = createServerTimedValue(
    (now) =>
      turnLeftMs(props.game, props.side, {
        limit: props.limit,
        nowMs: offlineSince() ?? now,
      }),
    (ms, now) =>
      offlineSince() !== null || !deciding() || ms <= 0
        ? null
        : now + liveClockStepMs(ms)
  );
  return (
    <TimeLeft
      scope="match"
      side={props.side}
      running={
        props.disconnected !== true && offlineSince() === null && deciding()
      }
      name={gameSideLabel(props.game.fen, props.side)}
      low={deciding() && left() <= TURN_LOW_MS}
      remaining={liveClockLabel(left())}
      duration={clockLabel(left())}
    />
  );
}

/** The seat's time: its turn's, its game clock's, or none at all. */
export function SeatClock(props: SeatClockProps): JSX.Element {
  const rules = useTurnGames();
  const timed = () =>
    props.game.white_ms !== null && props.game.black_ms !== null;
  return (
    <Show
      when={matchTurnLimit(props.game, rules)}
      fallback={
        <Show when={timed()}>
          <MultiplayerClock
            game={props.game}
            side={props.side}
            disconnected={props.disconnected}
          />
        </Show>
      }
    >
      {(limit) => (
        <TurnClock
          game={props.game}
          side={props.side}
          disconnected={props.disconnected}
          limit={limit()}
        />
      )}
    </Show>
  );
}

/** One side's multiplayer clock, shown to both people and to watchers. */
export function MultiplayerClock(props: SeatClockProps): JSX.Element {
  const gameSideLabel = useGameSideLabel();
  const offlineSince = useOfflineSince();
  const daily = () => isDailyTimeControl(props.game.time_control);
  const time = createServerTimedValue(
    (now) => {
      const at = offlineSince() ?? now;
      const left = clockLeftMs(props.game, props.side, at);
      const low = clockLowOnTime(props.game, props.side, at);
      return daily()
        ? { shown: dailyClockLabel(left), spoken: dailyClockSpoken(left), low }
        : {
            shown: liveClockLabel(left),
            spoken: clockLabel(left),
            low,
          };
    },
    (_value, now) => {
      if (
        offlineSince() !== null ||
        !clockRunning(props.game) ||
        sideToMove(props.game) !== props.side
      )
        return null;
      const left = clockLeftMs(props.game, props.side, now);
      if (left <= 0) return null;
      return now + (daily() ? dailyClockStepMs(left) : liveClockStepMs(left));
    }
  );
  return (
    <TimeLeft
      scope="match"
      side={props.side}
      running={
        props.disconnected !== true &&
        offlineSince() === null &&
        clockRunning(props.game) &&
        sideToMove(props.game) === props.side
      }
      name={gameSideLabel(props.game.fen, props.side)}
      low={time().low}
      remaining={time().shown}
      duration={time().spoken}
    />
  );
}
