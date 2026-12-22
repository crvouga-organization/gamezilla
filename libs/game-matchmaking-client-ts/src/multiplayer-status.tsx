import type { MultiplayerGame } from '@libs/game-matchmaking-shared-ts/game-state';
import {
  awaitingSetups,
  bothHaveMoved,
  setupReadySides,
} from '@libs/game-matchmaking-shared-ts/game-state';
import {
  matchDrawn,
  matchWinners,
} from '@libs/game-matchmaking-shared-ts/match-winners';
import { multiplayerOfferStatus } from '@libs/game-matchmaking-shared-ts/multiplayer-offer';
import {
  MULTIPLAYER_SIDES,
  multiplayerOwner,
  multiplayerSideOf,
  multiplayerSides,
} from '@libs/game-matchmaking-shared-ts/multiplayer-roster';
import {
  isDailyTimeControl,
  timeControlOf,
} from '@libs/game-matchmaking-shared-ts/time-control';
import {
  type NextActor,
  TurnUpdate,
} from '@pkgs/game-ui-client-ts/game-command';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { useGamePresentation } from '@pkgs/turn-game-client-ts/turn-games-context';
import { useGameSideLabel } from '@pkgs/turn-game-client-ts/use-game-side-label';
import { Phrase } from '@pkgs/ui-semantic-client-ts/semantic-content';
import {
  Status,
  Supplement,
} from '@pkgs/ui-semantic-client-ts/semantic-status';

import type { JSX } from '@solidjs/web';
import { createMemo, Match, Show, Switch } from 'solid-js';
import type { MultiplayerViewer } from './multiplayer-seat';
import { FirstMoveCountdown, timeLeftWords } from './multiplayer-time-left';
import { timeControlText } from './time-control-name';
import type { LowOnTime } from './use-low-on-time';
import { useShownName } from './use-shown-name';

type MultiplayerStatusProps = {
  readonly game: MultiplayerGame;
  readonly viewer: MultiplayerViewer;
  /** The winner's name, for a watcher or another participant. */
  readonly winnerName: string;
  /** The clock that is low on time, if one is. */
  readonly lowOnTime: LowOnTime | null;
  /**
   * The board's own words about live play (`GameFrameBoardSession.line`:
   * Light Cycles' round and who rides), said here in place of the game's
   * turn words, so nothing is written around the board that could move it.
   */
  readonly boardLine?: string | null | undefined;
};

type StatusProps = MultiplayerStatusProps;

const ownSide = (props: StatusProps) =>
  multiplayerSideOf(props.game, props.viewer.myId) ?? 'white';

function useFrameTurnStatus(props: StatusProps): () => string | null {
  const presentation = useGamePresentation();
  const names = new Map(
    MULTIPLAYER_SIDES.map((side) => [
      side,
      useShownName(() => multiplayerOwner(props.game, side)),
    ])
  );
  return () =>
    props.game.outcome === 'ongoing' && !awaitingSetups(props.game)
      ? (props.boardLine ?? null) ||
        presentation(props.game.fen).frame.turnStatus(
          props.game.fen,
          multiplayerSideOf(props.game, props.viewer.myId),
          [],
          (side) =>
            multiplayerOwner(props.game, side)
              ? names.get(side)?.() || null
              : null
        )
      : null;
}

function PlayerResult(props: { readonly match: StatusProps }): JSX.Element {
  const winners = () => matchWinners(props.match.game);
  const won = () => winners().includes(ownSide(props.match));
  return (
    <Switch>
      <Match when={props.match.game.outcome === 'aborted'}>
        <Trans>
          The <Supplement purpose="description">multiplayer </Supplement>game
          was aborted
          <Supplement purpose="description">.</Supplement>
        </Trans>
      </Match>
      <Match when={matchDrawn(props.match.game)}>
        <Trans>
          The <Supplement purpose="description">multiplayer </Supplement>game
          was drawn
          <Supplement purpose="description">.</Supplement>
        </Trans>
      </Match>
      <Match when={won() && winners().length > 1 && props.match.winnerName}>
        <Trans>
          You shared the win with {props.match.winnerName}
          <Supplement purpose="description">
            {' '}
            in the multiplayer game.
          </Supplement>
        </Trans>
      </Match>
      <Match when={won()}>
        <Trans>
          You won
          <Supplement purpose="description"> the multiplayer game.</Supplement>
        </Trans>
      </Match>
      <Match when={multiplayerSides(props.match.game).length > 2}>
        <Trans>
          {props.match.winnerName} won
          <Supplement purpose="description"> the multiplayer game.</Supplement>
        </Trans>
      </Match>
      <Match when={!won()}>
        <Trans>
          You lost
          <Supplement purpose="description"> the multiplayer game.</Supplement>
        </Trans>
      </Match>
    </Switch>
  );
}

type TurnWords = {
  readonly turnStatus: () => string | null;
  readonly turnName: () => string;
};

type TurnStatusProps = { readonly match: StatusProps } & TurnWords;

function PlayerSeatWords(props: { readonly match: StatusProps }): JSX.Element {
  const gameSideLabel = useGameSideLabel();
  const count = () => multiplayerSides(props.match.game).length;
  const timed = () => timeControlOf(props.match.game.time_control) !== null;
  return (
    <>
      <Show
        when={count() > 2}
        fallback={
          <>
            <Show when={props.match.viewer.opponentName}>
              <Trans>
                Matched with {props.match.viewer.opponentName}, rated{' '}
                {props.match.viewer.opponentRating}.
              </Trans>{' '}
            </Show>
            <Show when={timed()}>
              <Trans>
                Time control: {timeControlText(props.match.game.time_control)}.
              </Trans>{' '}
            </Show>
          </>
        }
      >
        <Show
          when={timed()}
          fallback={<Trans>A multiplayer game for {count()} players.</Trans>}
        >
          <Trans>
            A multiplayer game for {count()} players at{' '}
            {timeControlText(props.match.game.time_control)}.
          </Trans>
        </Show>{' '}
      </Show>
      <Trans>
        You are {gameSideLabel(props.match.game.fen, ownSide(props.match))}.
      </Trans>{' '}
    </>
  );
}

function PlayerTurnWords(props: TurnStatusProps): JSX.Element {
  const count = () => multiplayerSides(props.match.game).length;
  return (
    <>
      <Show
        when={
          count() === 2 && props.match.game.turn !== '' && props.turnStatus()
        }
      >
        <Show
          when={props.match.game.turn === props.match.viewer.myId}
          fallback={<Trans>Your opponent's turn.</Trans>}
        >
          <Trans>Your turn.</Trans>
        </Show>{' '}
      </Show>
      <Show
        when={count() > 2 && props.match.game.turn !== '' && props.turnStatus()}
      >
        <Show when={props.turnName()}>
          <Trans>{props.turnName()}'s turn.</Trans>
        </Show>{' '}
      </Show>
    </>
  );
}

function PlayerSetupLine(props: { readonly match: StatusProps }): JSX.Element {
  const ready = () =>
    setupReadySides(props.match.game).includes(ownSide(props.match));
  const many = () => multiplayerSides(props.match.game).length > 2;
  return (
    <Show when={ready()} fallback={<Trans>Choose your private setup.</Trans>}>
      <Show
        when={many()}
        fallback={<Trans>Waiting for the other player's setup.</Trans>}
      >
        <Trans>Waiting for the other players' setups.</Trans>
      </Show>
    </Show>
  );
}

function PlayerTurnFallback(props: TurnStatusProps): JSX.Element {
  const count = () => multiplayerSides(props.match.game).length;
  return (
    <Show
      when={!awaitingSetups(props.match.game)}
      fallback={<PlayerSetupLine match={props.match} />}
    >
      <Show
        when={props.match.game.turn !== ''}
        fallback={<Trans>Game in progress.</Trans>}
      >
        <Show
          when={props.match.game.turn === props.match.viewer.myId}
          fallback={
            <Show
              when={count() > 2}
              fallback={<Trans>Your opponent's turn.</Trans>}
            >
              <Show when={props.turnName()}>
                <Trans>{props.turnName()}'s turn.</Trans>
              </Show>
            </Show>
          }
        >
          <Trans>Your turn.</Trans>
        </Show>
      </Show>
    </Show>
  );
}

function PlayerTurnLine(props: TurnStatusProps): JSX.Element {
  return (
    <Show
      when={props.turnStatus()}
      fallback={
        <PlayerTurnFallback
          match={props.match}
          turnName={props.turnName}
          turnStatus={props.turnStatus}
        />
      }
    >
      {(status) => <>{status()}</>}
    </Show>
  );
}

function PlayerHeadline(props: { readonly match: StatusProps }): JSX.Element {
  const turnStatus = useFrameTurnStatus(props.match);
  const turnName = useShownName(() => props.match.game.turn);
  return (
    <Show
      when={props.match.game.outcome === 'ongoing'}
      fallback={<PlayerResult match={props.match} />}
    >
      <Supplement purpose="description">
        <PlayerSeatWords match={props.match} />
        <PlayerTurnWords
          match={props.match}
          turnStatus={turnStatus}
          turnName={turnName}
        />
      </Supplement>
      <PlayerTurnLine
        match={props.match}
        turnStatus={turnStatus}
        turnName={turnName}
      />
    </Show>
  );
}

function WatcherLead(props: {
  readonly match: Pick<StatusProps, 'game'>;
}): JSX.Element {
  const presentation = useGamePresentation();
  return (
    <Show
      when={props.match.game.outcome === 'ongoing'}
      fallback={
        <Supplement purpose="description">
          <Trans>
            Watching multiplayer {presentation(props.match.game.fen).name()}.
          </Trans>
        </Supplement>
      }
    >
      <Trans>
        Watching multiplayer {presentation(props.match.game.fen).name()}.
      </Trans>
    </Show>
  );
}

function WatcherTurn(props: TurnStatusProps): JSX.Element {
  return (
    <Show
      when={props.turnStatus()}
      fallback={
        <Show
          when={
            props.match.game.outcome === 'ongoing' &&
            multiplayerSides(props.match.game).length > 2
          }
        >
          {' '}
          <Show when={props.turnName()}>
            <Trans>{props.turnName()}'s turn.</Trans>
          </Show>
        </Show>
      }
    >
      {(status) => (
        <>
          <Show
            when={
              multiplayerSides(props.match.game).length > 2 &&
              props.match.game.turn !== ''
            }
          >
            <Supplement purpose="description">
              {' '}
              <Show when={props.turnName()}>
                <Trans>{props.turnName()}'s turn.</Trans>
              </Show>
            </Supplement>
          </Show>{' '}
          {status()}
        </>
      )}
    </Show>
  );
}

function WatcherOutcome(props: { readonly match: StatusProps }): JSX.Element {
  return (
    <>
      <Show
        when={
          props.match.winnerName && matchWinners(props.match.game).length > 0
        }
      >
        {' '}
        <Trans>
          {props.match.winnerName} won
          <Supplement purpose="description"> the multiplayer game.</Supplement>
        </Trans>
      </Show>
      <Show when={matchDrawn(props.match.game)}>
        {' '}
        <Trans>
          The<Supplement purpose="description"> multiplayer</Supplement> game
          was drawn
          <Supplement purpose="description">.</Supplement>
        </Trans>
      </Show>
    </>
  );
}

function WatcherHeadline(props: { readonly match: StatusProps }): JSX.Element {
  const turnStatus = useFrameTurnStatus(props.match);
  const turnName = useShownName(() => props.match.game.turn);
  return (
    <>
      <WatcherLead match={props.match} />
      <WatcherTurn
        match={props.match}
        turnStatus={turnStatus}
        turnName={turnName}
      />
      <WatcherOutcome match={props.match} />
    </>
  );
}

function LowOnTimeWords(props: { readonly match: StatusProps }): JSX.Element {
  const gameSideLabel = useGameSideLabel();
  return (
    <Show when={props.match.lowOnTime}>
      {(low) => (
        <Supplement purpose="description">
          {' '}
          <Trans>
            {gameSideLabel(props.match.game.fen, low().side)} is low on time,
            with {timeLeftWords(low().leftMs)} left.
          </Trans>
        </Supplement>
      )}
    </Show>
  );
}

function Reason(props: { readonly game: MultiplayerGame }): JSX.Element {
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

function RatingChange(props: { readonly match: StatusProps }): JSX.Element {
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

function drawStatusOf(props: StatusProps) {
  return multiplayerOfferStatus({
    game: props.game,
    open: props.game.outcome === 'ongoing',
    actorId: props.viewer.myId,
    offerBy: props.game.draw_offer_by,
    votes: props.game.draw_votes,
  });
}

function rematchStatusOf(props: StatusProps) {
  return multiplayerOfferStatus({
    game: props.game,
    open: props.game.outcome !== 'ongoing' && props.game.outcome !== 'aborted',
    actorId: props.viewer.myId,
    offerBy: props.game.rematch_offer_by,
    votes: props.game.rematch_votes,
  });
}

function DrawOfferWords(props: { readonly match: StatusProps }): JSX.Element {
  const drawName = useShownName(() => props.match.game.draw_offer_by ?? '');
  const status = () => drawStatusOf(props.match);
  return (
    <>
      <Show when={status().state === 'answer' && drawName()}>
        <Trans>
          {drawName()} offered you a
          <Supplement purpose="description"> multiplayer</Supplement> draw.
        </Trans>
        <Show when={status().total > 2}>
          {' '}
          <Trans>
            ({status().agreed} of {status().total} agreed)
          </Trans>
        </Show>{' '}
      </Show>
      <Show when={status().state === 'offered'}>
        <Show
          when={status().total > 2}
          fallback={<Trans>You offered a draw.</Trans>}
        >
          <Trans>
            Draw offered ({status().agreed} of {status().total} agreed).
          </Trans>
        </Show>{' '}
      </Show>
    </>
  );
}

function RematchOfferWords(props: {
  readonly match: StatusProps;
}): JSX.Element {
  const rematchName = useShownName(
    () => props.match.game.rematch_offer_by ?? ''
  );
  const status = () => rematchStatusOf(props.match);
  return (
    <>
      <Show when={status().state === 'answer' && rematchName()}>
        <Trans>
          {rematchName()} offered you a
          <Supplement purpose="description"> multiplayer</Supplement> rematch.
        </Trans>
        <Show when={status().total > 2}>
          {' '}
          <Trans>
            ({status().agreed} of {status().total} agreed)
          </Trans>
        </Show>{' '}
      </Show>
      <Show when={status().state === 'offered'}>
        <Show
          when={status().total > 2}
          fallback={<Trans>Rematch offered. Waiting for your opponent.</Trans>}
        >
          <Trans>
            Rematch offered ({status().agreed} of {status().total} agreed).
          </Trans>
        </Show>{' '}
      </Show>
    </>
  );
}

function Offers(props: { readonly match: StatusProps }): JSX.Element {
  return (
    <>
      <DrawOfferWords match={props.match} />
      <RematchOfferWords match={props.match} />
    </>
  );
}

/** After the headline: why a finished game ended, offers, the rating change. */
export function MultiplayerStatusDetail(
  props: StatusProps & {
    /** The rating change is said elsewhere (the result card's own row). */
    readonly withoutRating?: boolean | undefined;
  }
): JSX.Element {
  return (
    <>
      <Show when={props.game.outcome !== 'ongoing'}>
        <Reason game={props.game} />{' '}
      </Show>
      <Offers match={props} />
      <Show when={props.withoutRating !== true}>
        <RatingChange match={props} />
      </Show>
    </>
  );
}

/** What the game did to the person's rating, as its own badge. */
export function MultiplayerRatingChange(props: StatusProps): JSX.Element {
  return <RatingChange match={props} />;
}

export function multiplayerStatusHasDetail(props: StatusProps): boolean {
  const game = props.game;
  if (game.outcome !== 'ongoing') return true;
  if (!props.viewer.participant) return false;
  const draw = drawStatusOf(props).state;
  const rematch = rematchStatusOf(props).state;
  return (
    draw === 'answer' ||
    draw === 'offered' ||
    rematch === 'answer' ||
    rematch === 'offered' ||
    game[`${ownSide(props)}_rating_diff`] != null
  );
}

function drawOfferedToMe(props: StatusProps): boolean {
  return props.viewer.participant && drawStatusOf(props).state === 'answer';
}

const ownClockLow = (props: StatusProps): boolean =>
  props.lowOnTime !== null &&
  props.viewer.participant &&
  props.lowOnTime.side === ownSide(props);

function nextActor(props: StatusProps): NextActor {
  if (props.game.outcome !== 'ongoing' || !props.viewer.participant)
    return 'none';
  if (props.game.turn === props.viewer.myId) return 'viewer';
  return awaitingFirstMoves(props) ? 'none' : 'opponent';
}

const needsSetup = (props: StatusProps): boolean =>
  props.viewer.participant &&
  !setupReadySides(props.game).includes(ownSide(props));

const awaitingFirstMoves = (props: StatusProps): boolean =>
  props.game.outcome === 'ongoing' &&
  props.game.clock_at_ms !== null &&
  props.game.paused_at_ms === null &&
  !bothHaveMoved(props.game) &&
  !isDailyTimeControl(props.game.time_control);

/**
 * The headline: a paused game says so first, then whose turn it is or how
 * the game ended, and for a listener a clock that became low on time.
 */
export function MultiplayerStatusTitle(props: StatusProps): JSX.Element {
  return (
    <>
      <Show
        when={
          props.game.outcome === 'ongoing' && props.game.paused_at_ms !== null
        }
      >
        <Phrase purpose="citation" testId="multiplayer-paused">
          <Show
            when={timeControlOf(props.game.time_control) !== null}
            fallback={<Trans>Multiplayer game is paused.</Trans>}
          >
            <Trans>Multiplayer clocks are paused.</Trans>
          </Show>{' '}
        </Phrase>
      </Show>
      <Show
        when={props.viewer.participant}
        fallback={<WatcherHeadline match={props} />}
      >
        <PlayerHeadline match={props} />
      </Show>
      <LowOnTimeWords match={props} />
    </>
  );
}

function createTitleWords(props: StatusProps): () => string {
  const turnStatus = useFrameTurnStatus(props);
  const turnName = useShownName(() => props.game.turn);
  return createMemo(() => {
    const { game, viewer } = props;
    const opp = viewer.participant ? viewer.opponentName : '';
    const setups = setupReadySides(game).join(',');
    return `${game.outcome}|${game.paused_at_ms !== null}|${awaitingFirstMoves(props)}|${drawOfferedToMe(props)}|${awaitingSetups(game)}|${setups}|${game.turn}|${turnName()}|${turnStatus() ?? ''}|${props.winnerName}|${opp}|${props.lowOnTime?.side ?? ''}`;
  });
}

function createDetailWords(props: StatusProps): () => string {
  const drawName = useShownName(() => props.game.draw_offer_by ?? '');
  const rematchName = useShownName(() => props.game.rematch_offer_by ?? '');
  return createMemo(() => {
    const { game } = props;
    const side = ownSide(props);
    const draw = drawStatusOf(props);
    const rematch = rematchStatusOf(props);
    const flagged =
      multiplayerSides(game).find((entry) => game[`${entry}_ms`] === 0) ?? '';
    return `${game.outcome}|${game.reason ?? ''}|${flagged}|${draw.state}:${draw.agreed}/${draw.total}:${drawName()}|${rematch.state}:${rematch.agreed}/${rematch.total}:${rematchName()}|${props.viewer.participant}|${game[`${side}_rating_diff`] ?? ''}|${game[`${side}_rating`] ?? ''}`;
  });
}

function MatchTitle(props: { readonly match: StatusProps }): JSX.Element {
  return (
    <MultiplayerStatusTitle
      game={props.match.game}
      viewer={props.match.viewer}
      winnerName={props.match.winnerName}
      lowOnTime={props.match.lowOnTime}
      boardLine={props.match.boardLine}
    />
  );
}

function MatchAnnouncementTitle(props: {
  readonly match: StatusProps;
  readonly words: () => string;
}): JSX.Element {
  return (
    <Show
      when={drawOfferedToMe(props.match)}
      fallback={
        <Show
          when={awaitingFirstMoves(props.match)}
          fallback={
            <Show when={props.words()} keyed>
              {(_words) => <MatchTitle match={props.match} />}
            </Show>
          }
        >
          <Supplement purpose="description">
            <MatchTitle match={props.match} />
          </Supplement>
        </Show>
      }
    >
      <Supplement purpose="description">
        <MatchTitle match={props.match} />{' '}
      </Supplement>
      <Offers match={props.match} />
    </Show>
  );
}

/**
 * Where the game stands, in one line under the board: whose turn, or how it
 * ended and why. It is the screen's live announcement, so a listener hears
 * colour, turn, offers and the result as they change.
 */
export function MultiplayerStatus(props: StatusProps): JSX.Element {
  const titleWords = createTitleWords(props);
  const detailWords = createDetailWords(props);
  return (
    <TurnUpdate
      event="match"
      actor={nextActor(props)}
      lowTime={ownClockLow(props)}
      answerRequired={drawOfferedToMe(props)}
      countdownOnly={
        awaitingFirstMoves(props) && !multiplayerStatusHasDetail(props)
      }
      testId="multiplayer-announcement"
      wording={titleWords()}
      detailWording={detailWords()}
      title={<MatchAnnouncementTitle match={props} words={titleWords} />}
      detail={
        multiplayerStatusHasDetail(props) && !drawOfferedToMe(props) ? (
          <MultiplayerStatusDetail
            game={props.game}
            viewer={props.viewer}
            winnerName={props.winnerName}
            lowOnTime={props.lowOnTime}
            boardLine={props.boardLine}
          />
        ) : undefined
      }
      deadline={
        awaitingFirstMoves(props) ? (
          <FirstMoveCountdown
            game={props.game}
            viewer={props.viewer}
            needsSetup={needsSetup(props)}
          />
        ) : undefined
      }
    />
  );
}
