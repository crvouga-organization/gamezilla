import {
  awaitingSetups,
  type MultiplayerGame,
} from '@product/game-matchmaking-shared/game-state';
import { multiplayerDeadlineMs } from '@product/game-matchmaking-shared/multiplayer-clock';
import { useServerAheadMs } from '@product/game-session-client/server-time';
import { t } from '@lingui/core/macro';
import { FirstTurn } from '@platform/game-ui-client/participants';
import { countdownCue } from '@platform/turn-game-client/game-cue-moments';
import { useGameCuePort } from '@platform/turn-game-client/game-cue-port';
import type { JSX } from '@solidjs/web';
import type { MultiplayerViewer } from './multiplayer-seat';
import { useOfflineSince } from './use-offline-since';

const SECOND_MS = 1000;
const MINUTE_S = 60;
const HOUR_S = 60 * MINUTE_S;
const DAY_MINUTES = 24 * 60;

export const daysText = (days: number): string =>
  days === 1 ? t`1 day` : t`${days} days`;
export const hoursText = (hours: number): string =>
  hours === 1 ? t`1 hour` : t`${hours} hours`;
export const minutesText = (minutes: number): string =>
  minutes === 1 ? t`1 minute` : t`${minutes} minutes`;
const secondsText = (seconds: number): string =>
  seconds === 1 ? t`1 second` : t`${seconds} seconds`;

function pair(larger: string, smaller: string, rest: number): string {
  return rest === 0 ? larger : `${larger} ${smaller}`;
}

export function timeLeftWords(ms: number): string {
  const seconds = Math.ceil(Math.max(0, ms) / SECOND_MS);
  if (seconds < MINUTE_S) return secondsText(seconds);
  if (seconds < HOUR_S)
    return pair(
      minutesText(Math.floor(seconds / MINUTE_S)),
      secondsText(seconds % MINUTE_S),
      seconds % MINUTE_S
    );
  const minutes = Math.ceil(seconds / MINUTE_S);
  if (minutes < DAY_MINUTES)
    return pair(
      hoursText(Math.floor(minutes / 60)),
      minutesText(minutes % 60),
      minutes % 60
    );
  const hours = Math.ceil(minutes / 60);
  return pair(
    daysText(Math.floor(hours / 24)),
    hoursText(hours % 24),
    hours % 24
  );
}

export function FirstMoveCountdown(props: {
  readonly game: MultiplayerGame;
  readonly viewer: MultiplayerViewer;
  readonly needsSetup: boolean;
}): JSX.Element {
  const offlineSince = useOfflineSince();
  const ahead = useServerAheadMs();
  const onDevice = (at: number | null) => (at === null ? null : at - ahead());
  const cues = useGameCuePort();
  const setupPhase = () => awaitingSetups(props.game);
  const needsMyAction = () =>
    setupPhase() ? props.needsSetup : props.game.turn === props.viewer.myId;
  return (
    <FirstTurn
      phase={setupPhase() ? 'setup' : 'firstMove'}
      responsible={needsMyAction()}
      deadline={onDevice(multiplayerDeadlineMs(props.game))}
      pausedAt={onDevice(offlineSince())}
      onSecond={(left) => {
        const cue = countdownCue(left);
        if (needsMyAction() && cue !== null) cues.play(cue);
      }}
    />
  );
}
