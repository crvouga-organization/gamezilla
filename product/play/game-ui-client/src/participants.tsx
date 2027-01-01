import { createSteadyEffect } from '@platform/clock-client/steady';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Avatar } from '@platform/ui-client/avatar';
import { Phrase } from '@platform/ui-semantic-client/semantic-content';
import { Signal, Status } from '@platform/ui-semantic-client/semantic-status';
import { Show, useContext } from 'solid-js';
import { GameClock, PlayClock, useClockWarning } from './game-clock';
import { GameCountdown } from './game-countdown';
import { GameTableSeat } from './game-table-seat';

export {
  GameTableSeats as TableParticipants,
  useGameTableSeat as useParticipant,
} from './game-table-seat';

import type { JSX } from '@solidjs/web';
import type { GamePlayerState, GameSeatStat } from './game-player-parts/index';
import { GamePlayerChip, GamePlayerRail } from './game-player-rail/index';
import { type Participant, participantLook } from './game-seat-swatch/index';

export type { GamePlayerState, GameSeatStat } from './game-player-parts/index';
export { type Participant, Side } from './game-seat-swatch/index';

/** Group the participants for a live session, match or historical record. */
export function Players(props: {
  children: JSX.Element;
  scope: 'match' | 'session' | 'history';
}) {
  const { t } = useLingui();
  return (
    <GamePlayerRail
      aria-label={t`Players`}
      dataSet={
        props.scope === 'history'
          ? { testid: 'game-history-review-players' }
          : undefined
      }
    >
      {props.children}
    </GamePlayerRail>
  );
}

type ParticipantFacts = {
  identity: Participant | undefined;
  sideName: string | undefined;
  name: string;
  identification: JSX.Element;
  portrait: JSX.Element;
  relationship: JSX.Element;
  facts: JSX.Element;
} & (
  | { scope: 'history' }
  | {
      scope: 'session';
      nearest: boolean;
      side: string;
      inspect: (() => void) | undefined;
    }
  | { scope: 'match'; side: string; profileId: string; testId: string }
);
type PlayerProps = ParticipantFacts &
  (
    | { scope: 'history'; score?: GameSeatStat | null | undefined }
    | {
        scope: 'session' | 'match';
        deciding: boolean;
        score: GameSeatStat | null | undefined;
        participation: GamePlayerState | null | undefined;
        time: JSX.Element;
      }
  );

function playerData(player: PlayerProps) {
  switch (player.scope) {
    case 'history':
      return undefined;
    case 'session':
      return { testid: `game-session-${player.side}` };
    case 'match':
      return {
        testid: player.testId,
        side: player.side,
        'profile-id': player.profileId,
      };
  }
}
/** Identify a participant in context and include turn information when playing. */
export function Player(props: PlayerProps) {
  const current = () => (props.scope === 'history' ? undefined : props);
  const side = () =>
    props.identity ? participantLook(props.identity) : undefined;
  const near = () => props.scope === 'session' && props.nearest;
  const inspect = () => (props.scope === 'session' ? props.inspect : undefined);
  return (
    <GamePlayerChip
      name={props.name}
      nameContent={props.identification}
      avatar={props.portrait}
      nameTag={props.relationship}
      swatch={side()}
      swatchLabel={props.sideName}
      tags={props.facts}
      trailing={current()?.time}
      stat={props.score}
      state={current()?.participation}
      active={current()?.deciding}
      onPress={inspect()}
      placeTestId={near() ? 'game-session-seat-near' : undefined}
      dataSet={playerData(props)}
    />
  );
}

type TimeBudget = {
  side: string;
  name: string;
  remaining: string;
  running: boolean;
} & ({ scope: 'session' } | { scope: 'match'; low: boolean; duration: string });
/** Explain the remaining time against the participant's current budget. */
export function TimeLeft(props: TimeBudget) {
  const { t } = useLingui();
  const clock = useContext(PlayClock);
  if (clock)
    createSteadyEffect(
      () =>
        props.running && props.remaining === '0:00' ? props.side : undefined,
      (side) => {
        if (side === undefined) return;
        clock.setFlagged(side);
        return () =>
          clock.setFlagged((current) =>
            current === side ? undefined : current
          );
      }
    );
  const warning = useClockWarning(props);
  const describe = () => {
    const label = props.name;
    if (props.scope === 'session') return label;
    const left = props.duration;
    return props.low
      ? t`${label} has ${left} left and is low on time`
      : t`${label} has ${left} left`;
  };
  const scope = () =>
    props.scope === 'session' ? 'game-session' : 'multiplayer';
  return (
    <>
      <span class="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {warning()}
      </span>
      <GameClock
        active={props.running}
        value={props.remaining}
        label={props.name}
        low={props.scope === 'match' && props.low}
        ariaLabel={describe()}
        dataSet={{ testid: `${scope()}-${props.side}-clock` }}
      />
    </>
  );
}

/** Track the deadline for setup or the first move, accounting for pauses. */
export function FirstTurn(props: {
  phase: 'setup' | 'firstMove';
  responsible: boolean;
  deadline: number | null;
  pausedAt: number | null;
  onSecond: (left: number) => void;
}) {
  const { t } = useLingui();
  const words = () =>
    [
      t`Waiting for the first move`,
      t`Make your first move`,
      t`Waiting for private setup`,
      t`Finish your setup`,
    ] as const;
  const expired = () =>
    [t`Checking result…`, t`Reconnect to check the result`] as const;
  const current = () =>
    (props.phase === 'setup' ? 2 : 0) + Number(props.responsible);
  return (
    <GameCountdown
      deadline={props.deadline}
      pausedAt={props.pausedAt}
      onSecond={(left) => props.onSecond(left)}
      label={words()[current()]}
      expiredLabel={expired()[props.pausedAt === null ? 0 : 1]}
      labelRoom={[...words(), ...expired()]}
      dataSet={{ testid: 'multiplayer-first-move-countdown' }}
    />
  );
}

/** Associate a person's identity and role with their seat at the table. */
export function TableParticipant(props: {
  side: string;
  nearest: boolean;
  identification: JSX.Element;
  portrait?: JSX.Element;
  relationship?: JSX.Element;
  facts?: JSX.Element;
  inspect?: (() => void) | undefined;
}) {
  return (
    <GameTableSeat
      name={props.identification}
      avatar={props.portrait}
      nameTag={props.relationship}
      tags={props.facts}
      onPress={props.inspect}
      dataSet={{ testid: `game-session-${props.side}` }}
      placeTestId={props.nearest ? 'game-session-seat-near' : undefined}
    />
  );
}

/** Describe the person looking for a match and their requested time control. */
export function MatchSeeker(props: {
  person: { name: JSX.Element; avatar: JSX.Element };
  rating: string | undefined;
  timeControl: string | null;
}) {
  return (
    <GamePlayerChip
      avatar={props.person.avatar}
      name=""
      nameContent={
        <Show when={props.rating} fallback={props.person.name}>
          {(rating) => (
            <>
              {props.person.name}{' '}
              <Phrase
                purpose="reference"
                meaning="inactive"
                testId="multiplayer-search-rating"
              >
                ({rating()})
              </Phrase>
            </>
          )}
        </Show>
      }
      tags={
        <Status
          subject="identity"
          meaning="current"
          label={<Trans>You</Trans>}
        />
      }
      trailing={
        <Show when={props.timeControl}>
          {(control) => (
            <Status
              meaning="neutral"
              label={
                <Phrase purpose="citation" testId="multiplayer-waiting-clock">
                  {control()}
                </Phrase>
              }
            />
          )}
        </Show>
      }
      dataSet={{ testid: 'multiplayer-search-seat' }}
    />
  );
}

/** An unfilled seat in the player rail while matchmaking looks for opponent(s). */
export function WaitingSeat(props: {
  readonly label: string;
  readonly status?: JSX.Element | undefined;
  readonly offline?: boolean | undefined;
  readonly testId?: string | undefined;
}) {
  return (
    <GamePlayerChip
      avatar={
        <Show
          when={props.offline}
          fallback={<Avatar kind="emptySeat" size="sm" />}
        >
          <Signal event="disconnected" />
        </Show>
      }
      name={props.label}
      tags={
        <Show when={props.status}>
          {(status) => <Status meaning="neutral" label={status()} />}
        </Show>
      }
      dataSet={{ testid: props.testId ?? 'multiplayer-search-opponent-seat' }}
    />
  );
}
