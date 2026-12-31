import { Trans } from '@platform/lingui-solid-client/macro';
import {
  Status,
  Supplement,
} from '@platform/ui-semantic-client/semantic-status';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import { isFinished } from '@product/game-matchmaking-shared/game-state';
import { stakesOf } from '@product/game-matchmaking-shared/match-choice';
import {
  DRAWN_BY_ABSENCE,
  EVERYONE_LEFT,
  STAYED_AWAY,
} from '@product/game-matchmaking-shared/match-presence';
import { computerPlays } from '@product/game-matchmaking-shared/match-turn-limit';
import {
  multiplayerSideOf,
  multiplayerSides,
} from '@product/game-matchmaking-shared/multiplayer-roster';
import { useGamePresentation } from '@product/turn-game-client/turn-games-context';
import { useGameSideLabel } from '@product/turn-game-client/use-game-side-label';
import type { JSX } from '@solidjs/web';
import { Match, Show, Switch } from 'solid-js';
import type { MultiplayerViewer } from './multiplayer-seat';

type ResultProps = {
  readonly game: MultiplayerGame;
  readonly viewer: Pick<MultiplayerViewer, 'myId' | 'participant'>;
};

const ownSide = (props: ResultProps) =>
  multiplayerSideOf(props.game, props.viewer.myId) ?? 'white';

const lostByViewer = (props: ResultProps): boolean =>
  props.viewer.participant && props.game.outcome !== ownSide(props);

const leftByViewer = (props: ResultProps): boolean =>
  computerPlays(props.game, props.viewer.myId);

function AbsenceReason(props: ResultProps): JSX.Element {
  return (
    <Switch>
      <Match when={props.game.reason === STAYED_AWAY && lostByViewer(props)}>
        <Trans>You were away too long.</Trans>
      </Match>
      <Match when={props.game.reason === STAYED_AWAY}>
        <Trans>The other player stayed away.</Trans>
      </Match>
      <Match when={!leftByViewer(props)}>
        <Trans>Everyone else left.</Trans>
      </Match>
      <Match when={props.game.outcome === 'aborted'}>
        <Trans>Nobody won; the game was stopped before it was under way.</Trans>
      </Match>
    </Switch>
  );
}

/** Why a finished game ended. */
export function MultiplayerResultReason(props: ResultProps): JSX.Element {
  const gameSideLabel = useGameSideLabel();
  const presentation = useGamePresentation();
  const flagged = () =>
    gameSideLabel(
      props.game.fen,
      multiplayerSides(props.game).find(
        (side) => props.game[`${side}_ms`] === 0
      ) ?? 'white'
    );
  return (
    <Switch>
      <Match when={props.game.reason === 'participant withdrew'}>
        <Trans>A player left the round.</Trans>
      </Match>
      <Match
        when={[EVERYONE_LEFT, STAYED_AWAY].includes(props.game.reason ?? '')}
      >
        <AbsenceReason game={props.game} viewer={props.viewer} />
      </Match>
      <Match when={props.game.reason === DRAWN_BY_ABSENCE}>
        <Trans>Drawn because a player stayed away.</Trans>
      </Match>
      <Match when={props.game.reason === 'resignation'}>
        <Trans>By resignation.</Trans>
      </Match>
      <Match when={props.game.reason === 'timeout'}>
        <Trans>{flagged()} ran out of time.</Trans>
      </Match>
      <Match when={props.game.reason === 'timeout vs insufficient material'}>
        {presentation(props.game.fen).timeoutDrawDescription?.(
          multiplayerSides(props.game).find(
            (side) => props.game[`${side}_ms`] === 0
          ) ?? 'white'
        )}
      </Match>
      <Match when={props.game.reason === 'agreement'}>
        <Trans>Drawn by agreement.</Trans>
      </Match>
      <Match when={props.game.reason === 'abort'}>
        <Trans>Nobody won; the game was stopped before it was under way.</Trans>
      </Match>
      <Match when={props.game.reason === 'first move missed'}>
        <Trans>The first move wasn't made in time.</Trans>
      </Match>
      <Match when={props.game.reason === 'setup missed'}>
        <Trans>Private setup wasn't finished in time.</Trans>
      </Match>
      <Match when={props.game.reason === 'account deletion'}>
        <Trans>An account was deleted.</Trans>
      </Match>
      <Match when={props.game.reason !== null}>
        {presentation(props.game.fen).endingDescription(
          props.game.reason ?? ''
        )}
      </Match>
    </Switch>
  );
}

function CasualResult(props: { readonly match: ResultProps }): JSX.Element {
  return (
    <Show
      when={
        props.match.viewer.participant && isFinished(props.match.game.outcome)
      }
    >
      <Status
        subject="result"
        meaning="neutral"
        label={
          <Trans>
            Casual game, rating unchanged
            <Supplement purpose="description">.</Supplement>
          </Trans>
        }
        dataSet={{ testid: 'multiplayer-casual-result' }}
      />
    </Show>
  );
}

function RatingChange(props: { readonly match: ResultProps }): JSX.Element {
  const diff = () =>
    props.match.game[`${ownSide(props.match)}_rating_diff`] ?? null;
  const nextRating = (): number | null => {
    const delta = diff();
    if (delta === null) return null;
    const prior = Number.parseInt(
      props.match.game[`${ownSide(props.match)}_rating`] ?? '',
      10
    );
    return Number.isFinite(prior) ? prior + delta : null;
  };
  return (
    <Show when={props.match.viewer.participant && diff() !== null}>
      <Status
        subject="result"
        meaning={
          (diff() ?? 0) > 0
            ? 'success'
            : (diff() ?? 0) < 0
              ? 'destructive'
              : 'neutral'
        }
        label={
          <Show
            when={(diff() ?? 0) !== 0}
            fallback={
              <Trans>
                <Supplement purpose="description">Your </Supplement>Rating
                unchanged
                <Supplement purpose="description">.</Supplement>
              </Trans>
            }
          >
            <Trans>
              <Supplement purpose="description">Your </Supplement>Rating
              <Supplement purpose="description"> changed by</Supplement>{' '}
              {(diff() ?? 0) > 0 ? '+' : ''}
              {diff() ?? 0}
              <Show when={nextRating() !== null}> ({nextRating()})</Show>
              <Supplement purpose="description">.</Supplement>
            </Trans>
          </Show>
        }
        dataSet={{ testid: 'multiplayer-rating-change' }}
      />
    </Show>
  );
}

/** What the game did to the person's rating, as its own badge. */
export function MultiplayerRatingChange(props: ResultProps): JSX.Element {
  return (
    <Show
      when={stakesOf(props.game) === 'rated'}
      fallback={<CasualResult match={props} />}
    >
      <RatingChange match={props} />
    </Show>
  );
}
