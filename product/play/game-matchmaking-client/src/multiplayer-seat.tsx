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
import { standInSides } from '@product/game-matchmaking-shared/match-turn-limit';
import { multiplayerOwner } from '@product/game-matchmaking-shared/multiplayer-roster';
import { PrivateSetupReadiness } from '@product/game-session-client/game-frame-seat-tags';
import { Player } from '@product/game-ui-client/participants';
import { AccountAutomationLabel } from '@product/profile-client/account-automation-label';
import { UserProfileAvatar } from '@product/profile-client/user-profile-avatar';
import { UserUsername } from '@product/profile-client/user-username';
import { useGamePresentation } from '@product/turn-game-client/turn-games-context';
import { useGameSideLabel } from '@product/turn-game-client/use-game-side-label';

import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import { SeatClock } from './multiplayer-clocks';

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

function SeatRating(props: {
  readonly rating: string;
  readonly side: MultiplayerSide;
}): JSX.Element {
  return (
    <Show when={props.rating}>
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
  );
}

type SeatNameProps = {
  readonly game: MultiplayerGame;
  readonly side: MultiplayerSide;
  readonly profileId: string;
  readonly own: boolean;
  readonly viewer: MultiplayerViewer;
  readonly multiple?: boolean;
};

const ratingOf = (props: SeatNameProps): string =>
  props.game[`${props.side}_rating`] ?? '';

const diffOf = (props: SeatNameProps): number | null =>
  props.game.outcome === 'ongoing'
    ? null
    : (props.game[`${props.side}_rating_diff`] ?? null);

function OwnFigures(props: { readonly seat: SeatNameProps }): JSX.Element {
  return (
    <Show when={`${ratingOf(props.seat)}/${String(diffOf(props.seat))}`} keyed>
      {(_figures) => (
        <>
          <SeatRating rating={ratingOf(props.seat)} side={props.seat.side} />
          <SeatRatingDiff diff={diffOf(props.seat)} side={props.seat.side} />
        </>
      )}
    </Show>
  );
}

function SeatName(props: SeatNameProps): JSX.Element {
  return (
    <Phrase purpose="citation">
      <Show
        when={!props.own && !props.multiple}
        fallback={
          <>
            <UserUsername profileId={props.profileId} withAt={false} />
            <Show when={props.multiple} fallback={<OwnFigures seat={props} />}>
              <SeatRatingDiff diff={diffOf(props)} side={props.side} />
              <SeatRating rating={ratingOf(props)} side={props.side} />
            </Show>
          </>
        }
      >
        <Phrase purpose="citation" testId="multiplayer-opponent" liveValue>
          {`${props.viewer.opponentName} (${props.viewer.opponentRating})`}
        </Phrase>
        <SeatRatingDiff diff={diffOf(props)} side={props.side} />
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
  const rackInView = (): boolean =>
    frame().playfield === 'board-and-rack' &&
    props.match.own &&
    props.match.viewer.participant;
  const facts = (): readonly string[] =>
    rackInView()
      ? []
      : frame().seats.facts(props.match.position, props.match.side, []);
  return (
    <>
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
      <For each={facts()}>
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
  const profileId = () => multiplayerOwner(props.game, props.side);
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
