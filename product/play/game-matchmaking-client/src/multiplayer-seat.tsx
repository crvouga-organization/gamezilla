import { t } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';
import { Phrase } from '@platform/ui-semantic-client/semantic-content';
import {
  Status,
  Supplement,
} from '@platform/ui-semantic-client/semantic-status';
import type {
  MultiplayerGame,
  MultiplayerSide,
} from '@product/game-matchmaking-shared/game-state';
import {
  awaitingSetups,
  setupReadySides,
} from '@product/game-matchmaking-shared/game-state';
import { stakesOf } from '@product/game-matchmaking-shared/match-choice';
import { standInSides } from '@product/game-matchmaking-shared/match-turn-limit';
import { PrivateSetupReadiness } from '@product/game-session-client/game-frame-seat-tags';
import { RatedOpponent } from '@product/game-ui-client/game-subject';
import { Player } from '@product/game-ui-client/participants';
import { AccountAutomationLabel } from '@product/profile-client/account-automation-label';
import { UserProfileAvatar } from '@product/profile-client/user-profile-avatar';
import { UserUsername } from '@product/profile-client/user-username';
import {
  PlayerSafety,
  type SafetySubmission,
} from '@product/spaces-client/player-safety';
import { useGamePresentation } from '@product/turn-game-client/turn-games-context';
import { useGameSideLabel } from '@product/turn-game-client/use-game-side-label';

import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import { SeatClock } from './multiplayer-clocks';
import { useSeatReport } from './report-opponent-view';
import { shownProfileId } from './use-shown-name';

export type MultiplayerViewer = {
  readonly myId: string;
  readonly participant: boolean;
  readonly opponentName: string;
  readonly opponentRating: string;
};

function SeatRatingDiff(props: {
  readonly diff: number | null | undefined;
  readonly side: MultiplayerSide;
}): JSX.Element {
  const delta = () => props.diff ?? 0;

  const formatted = () =>
    delta() > 0 ? `+${String(delta())}` : String(delta());
  return (
    <Show when={props.diff !== null && props.diff !== undefined}>
      {' '}
      <Phrase
        purpose="reference"
        movement={{ delta: delta() }}
        testId={`multiplayer-seat-${props.side}-rating-diff`}
      >
        {formatted()}
      </Phrase>
    </Show>
  );
}

function SeatName(props: {
  readonly game: MultiplayerGame;
  readonly side: MultiplayerSide;
  readonly profileId: string;
  readonly own: boolean;
  readonly viewer: MultiplayerViewer;
  readonly multiple?: boolean;
}): JSX.Element {
  const rating = () => props.game[`${props.side}_rating`] ?? '';
  const diff = () =>
    props.game.outcome === 'ongoing' || stakesOf(props.game) !== 'rated'
      ? null
      : props.game[`${props.side}_rating_diff`];
  return (
    <Phrase purpose="citation">
      <Show
        when={!props.own && !props.multiple}
        fallback={
          <>
            <UserUsername profileId={props.profileId} withAt={false} />
            <Show when={props.multiple}>
              <SeatRatingDiff diff={diff()} side={props.side} />
            </Show>
            <Show when={rating()}>
              {(value) => (
                <>
                  {' '}
                  <Phrase
                    purpose="reference"
                    meaning="inactive"
                    testId={`multiplayer-seat-${props.side}-rating`}
                  >
                    ({value()})
                  </Phrase>
                </>
              )}
            </Show>
          </>
        }
      >
        <RatedOpponent
          name={props.viewer.opponentName}
          rating={props.viewer.opponentRating}
          testId="multiplayer-opponent"
        />
      </Show>
      <Show when={!props.multiple}>
        <SeatRatingDiff diff={diff()} side={props.side} />
      </Show>
    </Phrase>
  );
}

function OwnMark(props: {
  readonly position: string;
  readonly side: MultiplayerSide;
}): JSX.Element {
  const gameSideLabel = useGameSideLabel();
  return (
    <Status
      subject="identity"
      meaning="current"
      label={
        <Phrase purpose="citation" testId="multiplayer-colour">
          <Trans>You</Trans>
          <Supplement purpose="description">
            {' '}
            <Trans>play {gameSideLabel(props.position, props.side)}</Trans>
          </Supplement>
        </Phrase>
      }
    />
  );
}

type SeatProps = {
  readonly game: MultiplayerGame;
  readonly position: string;
  readonly side: MultiplayerSide;
  readonly own: boolean;
  readonly near: boolean;
  readonly viewer: MultiplayerViewer;
  readonly connected?: boolean | undefined;
  readonly onSafety?: SafetySubmission | undefined;
  readonly seatName?: string | undefined;
};

export function SetupReadiness(props: {
  readonly side: MultiplayerSide;
  readonly ready: boolean;
}): JSX.Element {
  return (
    <PrivateSetupReadiness
      testId={`multiplayer-setup-readiness-${props.side}`}
      ready={props.ready}
    />
  );
}

function SeatTags(
  props: { readonly match: SeatProps } & { readonly profileId: string }
): JSX.Element {
  const frame = () => useGamePresentation()(props.match.game.fen).frame;
  const report = useSeatReport();
  return (
    <>
      <Show
        when={
          props.profileId !== props.match.viewer.myId && props.match.game.id
        }
        keyed
      >
        <PlayerSafety
          compact
          userId={props.profileId}
          name={props.match.seatName || t`Player`}
          submit={props.match.onSafety}
          matchReport={report(
            props.profileId,
            props.match.viewer.participant,
            props.match.game.outcome
          )}
        />
      </Show>
      <Show when={awaitingSetups(props.match.game)}>
        <SetupReadiness
          side={props.match.side}
          ready={setupReadySides(props.match.game).includes(props.match.side)}
        />
      </Show>
      <Show when={!props.match.own && !props.match.game.red_id}>
        <AccountAutomationLabel profileId={props.profileId} />
      </Show>
      <Show
        when={
          props.match.connected === false &&
          props.profileId === props.match.viewer.myId
        }
      >
        <Status meaning="warning" label={<Trans>Offline</Trans>} />
      </Show>
      <For
        each={frame().seats.facts(props.match.position, props.match.side, [])}
      >
        {(fact) => <Status meaning="neutral" label={fact} />}
      </For>
      <Show when={standInSides(props.match.game).includes(props.match.side)}>
        <Status
          subject="seat-event"
          meaning="warning"
          label={<Trans>Stand-in bot</Trans>}
          dataSet={{ testid: `multiplayer-seat-${props.match.side}-stand-in` }}
        />
      </Show>
    </>
  );
}

type SeatFrame = ReturnType<ReturnType<typeof useGamePresentation>>['frame'];

function seatState(
  frame: SeatFrame,
  position: string,
  side: MultiplayerSide
): { readonly kind: 'out'; readonly label: string } | null {
  return frame.seats.out(position, side)
    ? { kind: 'out', label: t`Out` }
    : null;
}

function seatActive(props: SeatProps, profileId: string): boolean {
  return (
    props.game.outcome === 'ongoing' &&
    props.game.turn === profileId &&
    !(props.connected === false && profileId === props.viewer.myId)
  );
}

function seatTestId(props: SeatProps): string {
  if (props.game.red_id) return `multiplayer-seat-${props.side}`;
  return props.near ? 'multiplayer-seat-near' : 'multiplayer-seat-far';
}

/**
 * One side's seat in the list of players: identity, game-specific figures and
 * public facts in the displayed position, and the live clock. `own` is the person's own seat, or White's for a watcher; `near` is
 * the seat the list starts with. They are the same seat until the person
 * flips the board.
 */
export function MultiplayerSeat(props: SeatProps): JSX.Element {
  const presentation = useGamePresentation();
  const frame = () => presentation(props.game.fen).frame;
  const gameSideLabel = useGameSideLabel();
  const profileId = () => shownProfileId(props.game, props.side);
  return (
    <Player
      scope="match"
      deciding={seatActive(props, profileId())}
      portrait={<UserProfileAvatar profileId={profileId()} purpose="seat" />}
      name={props.own ? '' : props.viewer.opponentName}
      identification={
        <SeatName
          game={props.game}
          side={props.side}
          profileId={profileId()}
          own={props.own}
          multiple={Boolean(props.game.red_id)}
          viewer={props.viewer}
        />
      }
      relationship={
        <Show when={props.own && props.viewer.participant}>
          <OwnMark position={props.position} side={props.side} />
        </Show>
      }
      identity={{ gameId: presentation(props.game.fen).id, side: props.side }}
      sideName={gameSideLabel(props.position, props.side)}
      score={
        awaitingSetups(props.game)
          ? null
          : frame().seats.stat(props.position, props.side)
      }
      participation={seatState(frame(), props.position, props.side)}
      facts={<SeatTags match={props} profileId={profileId()} />}
      time={
        <SeatClock
          game={props.game}
          side={props.side}
          disconnected={props.connected === false}
        />
      }
      testId={seatTestId(props)}
      side={props.side}
      profileId={profileId()}
    />
  );
}
