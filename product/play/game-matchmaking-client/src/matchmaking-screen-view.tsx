import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  explained,
  Narrative,
  Phrase,
} from '@platform/ui-semantic-client/semantic-content';
import type { DenialView } from '@platform/ui-semantic-client/semantic-state';
import { Change, Refusal } from '@platform/ui-semantic-client/semantic-surface';
import type { PlayStakes } from '@product/game-matchmaking-shared/match-choice';
import { useResultReveal } from '@product/game-ui-client/game-activity';
import { KeepBoardInView } from '@product/game-ui-client/game-result/completion';

import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, Match, Show, Switch } from 'solid-js';
import { handOverText } from './hand-over-text';
import {
  type MatchedGamesLeftView,
  MatchmakingHomeView,
  type MultiplayerFindChoice,
} from './matchmaking-home-view';
import { MatchmakingPrivateSetupView } from './matchmaking-private-setup-view';
import { MatchmakingStageView } from './matchmaking-stage-view';
import { MultiplayerCommandsView } from './multiplayer-commands-view';
import {
  type MultiplayerConfirm,
  type MultiplayerGameCommands,
  type MultiplayerGameView,
  mayConfirm,
} from './multiplayer-game-view';
import { MultiplayerMovesView } from './multiplayer-moves-view';
import {
  MultiplayerNotices,
  MultiplayerOfflineLine,
} from './multiplayer-notices';
import type { MultiplayerRatingView } from './multiplayer-ratings';
import type { MultiplayerResultShown } from './multiplayer-result-card';
import { MultiplayerResultView } from './multiplayer-result-view';
import type { MultiplayerSearchBoard } from './multiplayer-search-board';
import { MultiplayerSearchingView } from './multiplayer-searching-view';
import { MultiplayerStatusView } from './multiplayer-status-view';
import type {
  MultiplayerSearchStats,
  MultiplayerSearchView,
  MultiplayerSearchYou,
} from './multiplayer-waiting';
import { ReportOpponentView, SeatReportContext } from './report-opponent-view';
import {
  type MultiplayerStage,
  multiplayerPlaying,
} from './use-multiplayer-stage';
import type { UnfinishedGame } from './use-unfinished-game';
import type { WaitingCrowd, WaitingHelp } from './waiting-help-view';

export type MultiplayerBoardSlot = (slots: {
  reviewing?: boolean;
  setup?: JSX.Element;
  feedback?: JSX.Element;
}) => JSX.Element;

export type MatchmakingScreenViewProps = {
  readonly title: string;
  /** How the game is won, in one sentence, where the game says. */
  readonly goal?: string | undefined;
  /** Where the search and the game stand; see `multiplayerStageOf`. */
  readonly stage: MultiplayerStage;
  /** Leaves finding an opponent for the game's choices. */
  readonly onLeave: () => void;
  readonly onCancelSearch?: (() => void) | undefined;
  /** Set in the `denied` stage: why, and the way forward. */
  readonly denial?: DenialView | undefined;
  /** A command the person may not give, such as a daily limit or finishing their current game first. */
  readonly commandDenial?: DenialView | undefined;
  readonly onDismissCommandDenial?: (() => void) | undefined;
  /** A refused command, in words. */
  readonly error: string | null;
  readonly online: boolean;
  readonly devicePending?: boolean;
  /** What a new search is for, at the time control this device chose. */
  readonly find: MultiplayerFindChoice;
  readonly onChooseTimeControl: (timeControl: string) => void;
  readonly onOpenSettings?: (() => void) | undefined;
  readonly onChooseStakes: (stakes: PlayStakes) => void;
  /** Starts a search, at the chosen time control when the game is timed. */
  readonly onFind: (timeControl: string | undefined) => Promise<void>;
  /** The person's unfinished game, offered in place of the search's command. */
  readonly returnTo?: UnfinishedGame | undefined;
  /** Goes back to that game's board. */
  readonly onReturn?: (() => void) | undefined;
  readonly onReview?: (() => void) | undefined;
  /** Today's matched games left, once few are, with the way to unlimited. */
  readonly gamesLeft?: MatchedGamesLeftView | undefined;
  /** The search under way; set in the `searching` stage. */
  readonly search: MultiplayerSearchView | null;
  /** Who is searching, as their own seat shows them. */
  readonly you?: MultiplayerSearchYou | undefined;
  /** The game's initial board preview for the searching loading state. */
  readonly searchBoard?: MultiplayerSearchBoard | undefined;
  /** Live queue and online stats for the searching sidebar. */
  readonly searchStats?: MultiplayerSearchStats | null | undefined;
  /** What fills the wait for an opponent without ending the search. */
  readonly waitingHelp?: WaitingHelp | undefined;
  /** Who else is waiting, for the words of a slow search. */
  readonly waitingCrowd?: WaitingCrowd | null | undefined;
  readonly ratings: readonly MultiplayerRatingView[];
  /** The matched game; set in the `setup`, `playing` and `finished` stages. */
  readonly game: MultiplayerGameView | null;
  readonly commands: MultiplayerGameCommands;
  /** The matched game's seats around its board. */
  readonly board: MultiplayerBoardSlot;
  readonly boardPending?: boolean | undefined;
  /** The one line that says where the matched game stands. */
  readonly status?: JSX.Element;
  readonly reactions?: JSX.Element;
  /** The person's own private setup for the matched game. */
  readonly setup?:
    | {
        readonly pending?: boolean;
        readonly watching?: boolean;
        readonly board?: JSX.Element;
        readonly status?: JSX.Element;
        readonly actions?: JSX.Element;
      }
    | undefined;
  /** How the matched game ended, for the result card. */
  readonly result?: MultiplayerResultShown | undefined;
  /** The confirmation open now, if any. */
  readonly confirming: MultiplayerConfirm | null;
  /** The game seats more than two: resigning draws the round for everyone. */
  readonly manyPlayers: boolean;
  /** Carries out the confirmed command. */
  readonly onConfirm: () => Promise<void>;
  readonly onCloseConfirm: () => void;
};

type Props = MatchmakingScreenViewProps;

function canCommand(match: Pick<Props, 'online' | 'devicePending'>): boolean {
  return match.online && !match.devicePending;
}

type ConfirmationRequest = {
  readonly match: Pick<
    Props,
    | 'confirming'
    | 'onCloseConfirm'
    | 'manyPlayers'
    | 'onConfirm'
    | 'game'
    | 'online'
    | 'devicePending'
    | 'stage'
  >;
};

function useConfirmation(props: ConfirmationRequest) {
  const { t } = useLingui();
  const ended = () =>
    props.match.stage === 'finished' || props.match.game?.newOpponent;
  const unavailable = () => {
    if (ended()) return t`This game has ended.`;
    if (!props.match.online) return t`Offline. Reconnect to confirm.`;
    if (props.match.devicePending)
      return t`This device needs control of the space to confirm.`;
    const { game, confirming } = props.match;
    if (game == null || confirming === null || !mayConfirm(game, confirming))
      return t`This action is no longer available.`;
    return null;
  };
  const confirm = () => {
    const reason = unavailable();
    return reason === null
      ? props.match.onConfirm()
      : Promise.reject(explained(reason));
  };
  return { ended, unavailable, confirm };
}

type Confirming = { readonly kind: MultiplayerConfirm | null };

function ConfirmQuestion(props: Confirming): JSX.Element {
  return (
    <Switch fallback={<Trans>Resign this game?</Trans>}>
      <Match when={props.kind === 'abort'}>
        <Trans>Abort this game?</Trans>
      </Match>
      <Match when={props.kind === 'claim-draw'}>
        <Trans>End this game in a draw?</Trans>
      </Match>
    </Switch>
  );
}

function ConfirmCommand(props: Confirming): JSX.Element {
  return (
    <Switch fallback={<Trans>Resign</Trans>}>
      <Match when={props.kind === 'abort'}>
        <Trans>Abort game</Trans>
      </Match>
      <Match when={props.kind === 'claim-draw'}>
        <Trans>Claim draw</Trans>
      </Match>
    </Switch>
  );
}

function ConfirmFailure(props: Confirming): JSX.Element {
  return (
    <Switch fallback={<Trans>Couldn't resign the game</Trans>}>
      <Match when={props.kind === 'abort'}>
        <Trans>Couldn't abort the game</Trans>
      </Match>
      <Match when={props.kind === 'claim-draw'}>
        <Trans>Couldn't claim the draw</Trans>
      </Match>
    </Switch>
  );
}

function ConfirmMessage(
  props: ConfirmationRequest & { readonly unavailable: string | null }
): JSX.Element {
  return (
    <Switch fallback={<Trans>Your opponent will win this game.</Trans>}>
      <Match when={props.unavailable}>
        {(reason) => (
          <Phrase purpose="citation" update="event">
            {reason()}
          </Phrase>
        )}
      </Match>
      <Match when={props.match.confirming === 'abort'}>
        <Trans>The game ends with no result and no rating change.</Trans>
      </Match>
      <Match when={props.match.confirming === 'claim-draw'}>
        <Trans>Your opponent is away. The game ends now, with no winner.</Trans>
      </Match>
      <Match when={props.match.game?.seat === 'kept'}>{handOverText()}</Match>
      <Match when={props.match.manyPlayers}>
        <Trans>The round will end in a draw for all players.</Trans>
      </Match>
    </Switch>
  );
}

function ConfirmSuccess(props: ConfirmationRequest): JSX.Element {
  return (
    <Switch fallback={<Trans>Game resigned</Trans>}>
      <Match when={props.match.confirming === 'abort'}>
        <Trans>Game aborted</Trans>
      </Match>
      <Match when={props.match.confirming === 'claim-draw'}>
        <Trans>Game drawn</Trans>
      </Match>
      <Match when={props.match.game?.seat === 'kept'}>
        <Trans>You left the game</Trans>
      </Match>
    </Switch>
  );
}

/** The confirmation of a command that ends the game, which outlives the screen under it. */
export function MatchmakingConfirmView(
  props: ConfirmationRequest
): JSX.Element {
  const visible = createMemo(() => props.match.confirming !== null);
  const { ended, unavailable, confirm } = useConfirmation(props);
  return (
    <Change
      consequence="destructive"
      visible={visible()}
      onClose={() => props.match.onCloseConfirm()}
      title={<ConfirmQuestion kind={props.match.confirming} />}
      message={
        <ConfirmMessage match={props.match} unavailable={unavailable()} />
      }
      submitDisabled={unavailable() !== null}
      errorTitle={<ConfirmFailure kind={props.match.confirming} />}
      errorBody={
        <Trans>
          The game may still be going. Check your connection and try again.
        </Trans>
      }
      operation={confirm}
      submitLabel={<ConfirmCommand kind={props.match.confirming} />}
      cancelLabel={
        <Show when={ended()} fallback={<Trans>Keep playing</Trans>}>
          <Trans>View result</Trans>
        </Show>
      }
      successTitle={<ConfirmSuccess match={props.match} />}
      submitDataSet={{ testid: 'multiplayer-confirm' }}
      dismissDataSet={{ testid: 'multiplayer-dismiss' }}
      cancelDataSet={{ testid: 'multiplayer-cancel' }}
      errorDataSet={{ testid: 'multiplayer-confirm-error' }}
    />
  );
}

const STAGES_WITH_THEIR_OWN_ALERT_STACK: ReadonlySet<MultiplayerStage> =
  new Set<MultiplayerStage>(['searching', 'setup', 'playing', 'finished']);

function MatchNotices(props: { match: Props }): JSX.Element {
  return (
    <MultiplayerNotices
      error={props.match.stage === 'playing' ? null : props.match.error}
      online={props.match.online}
      searching={props.match.stage === 'searching'}
      docked={
        props.match.stage === 'idle' && props.match.returnTo === undefined
      }
      playing={props.match.stage === 'playing'}
      inGame={STAGES_WITH_THEIR_OWN_ALERT_STACK.has(props.match.stage)}
    />
  );
}
function StatusPlace(props: { readonly match: Props }): JSX.Element {
  return (
    <MultiplayerStatusView
      stage={props.match.stage}
      clock={props.match.game?.timeControl}
      target={props.match.game?.target}
      stakes={props.match.game?.stakes}
      notices={<MatchNotices match={props.match} />}
      title={props.match.title}
      denial={props.match.denial}
      onLeave={props.match.onLeave}
    />
  );
}

function FindPlace(props: { readonly match: Props }): JSX.Element {
  return (
    <MatchmakingHomeView
      stage={props.match.stage}
      clock={props.match.game?.timeControl}
      target={props.match.game?.target}
      stakes={props.match.game?.stakes}
      notices={<MatchNotices match={props.match} />}
      title={props.match.title}
      goal={props.match.goal}
      find={props.match.find}
      retry={
        Boolean(props.match.error) && props.match.commandDenial === undefined
      }
      findRefused={!canCommand(props.match)}
      offline={!props.match.online}
      ratings={props.match.ratings}
      onChooseTimeControl={props.match.onChooseTimeControl}
      onOpenSettings={props.match.onOpenSettings}
      onChooseStakes={props.match.onChooseStakes}
      onFind={props.match.onFind}
      returnTo={props.match.returnTo}
      onReturn={props.match.onReturn}
      onReview={props.match.onReview}
      gamesLeft={props.match.gamesLeft}
    />
  );
}

function SearchingPlace(props: { readonly match: Props }): JSX.Element {
  return (
    <Show when={props.match.search}>
      {(search) => (
        <MultiplayerSearchingView
          stage={props.match.stage}
          clock={props.match.game?.timeControl}
          target={props.match.game?.target}
          stakes={props.match.game?.stakes}
          notices={<MatchNotices match={props.match} />}
          search={search()}
          cancel={props.match.onCancelSearch}
          you={props.match.you}
          searchBoard={props.match.searchBoard}
          stats={props.match.searchStats}
          help={props.match.waitingHelp}
          crowd={props.match.waitingCrowd}
          devicePending={props.match.devicePending === true}
          offline={!props.match.online}
        />
      )}
    </Show>
  );
}

type BoardPlace = {
  readonly match: Props;
  readonly game: MultiplayerGameView;
  readonly menuOpen: boolean;
  readonly onMenu: () => void;
  readonly onMoves: () => void;
};

function PrivateSetupPlace(
  props: Pick<BoardPlace, 'match' | 'game' | 'onMenu'>
): JSX.Element {
  return (
    <MatchmakingPrivateSetupView
      boardPending={props.match.boardPending || props.match.setup?.pending}
      stage={props.match.stage}
      clock={props.game.timeControl}
      target={props.game.target}
      stakes={props.game.stakes}
      notices={<MatchNotices match={props.match} />}
      title={props.match.title}
      setup={props.match.setup}
      board={props.match.board}
      status={props.match.status}
      game={props.game}
      onMenu={props.onMenu}
    />
  );
}

function MoveFeedback(props: { readonly error: string | null }): JSX.Element {
  return (
    <Show when={props.error}>
      {(reason) => (
        <Narrative purpose="metadata" update="event" testId="multiplayer-error">
          <Trans>That didn't go through.</Trans> {reason()}
        </Narrative>
      )}
    </Show>
  );
}

function BoardStatus(props: Pick<BoardPlace, 'match' | 'game'>): JSX.Element {
  return (
    <Show
      when={props.match.online || props.match.stage === 'finished'}
      fallback={
        <MultiplayerOfflineLine
          finished={props.game.newOpponent}
          answering={props.game.draw === 'answer'}
          absence={props.game.absence}
        />
      }
    >
      {props.match.status}
    </Show>
  );
}

function PlayPlace(props: BoardPlace): JSX.Element {
  const finalPosition = () => props.game.newOpponent;
  const held = createMemo<MultiplayerGameView>((shown) => {
    const game = props.game;
    if (!finalPosition() || shown === undefined) return game;
    const { leave, draw, drawVotes, absence } = shown;
    return { ...game, leave, draw, drawVotes, absence };
  });
  return (
    <MatchmakingStageView
      boardPending={props.match.boardPending}
      goal={props.match.goal}
      menuOpen={props.menuOpen}
      stage={props.match.stage}
      clock={props.match.game?.timeControl}
      target={props.match.game?.target}
      stakes={props.match.game?.stakes}
      notices={<MatchNotices match={props.match} />}
      title={props.match.title}
      board={props.match.board}
      actionFeedback={<MoveFeedback error={props.match.error} />}
      status={
        <>
          <BoardStatus match={props.match} game={props.game} />
          {props.match.reactions}
        </>
      }
      game={held()}
      commands={props.match.commands}
      onMenu={props.onMenu}
      onMoves={props.onMoves}
      canCommand={canCommand(props.match) && !finalPosition()}
    />
  );
}

function ResultPlace(
  props: Pick<BoardPlace, 'match' | 'game' | 'onMoves'>
): JSX.Element {
  const [asked, setAsked] = createSignal(false);
  const reporting = createMemo(
    () => asked() && props.game.reportable.length > 0
  );
  const result = () =>
    props.match.confirming === null && !reporting()
      ? props.match.result
      : undefined;
  return (
    <>
      <MultiplayerResultView
        boardPending={props.match.boardPending}
        stage={props.match.stage}
        clock={props.game.timeControl}
        target={props.game.target}
        stakes={props.game.stakes}
        notices={<MatchNotices match={props.match} />}
        title={props.match.title}
        board={props.match.board}
        reactions={props.match.reactions}
        result={result()}
        game={props.game}
        commands={props.match.commands}
        commandBlock={
          canCommand(props.match)
            ? null
            : props.match.online
              ? 'device'
              : 'offline'
        }
        onMoves={props.onMoves}
        onReport={() => setAsked(true)}
      />
      <ReportOpponentView
        visible={reporting()}
        opponents={props.game.reportable}
        online={props.match.online}
        devicePending={props.match.devicePending === true}
        onReport={props.match.commands.report}
        onClose={() => setAsked(false)}
      />
    </>
  );
}

type MatchedPlaceProps = {
  readonly match: Props;
  readonly game: MultiplayerGameView;
  readonly reveal: boolean;
};

function MatchedPlace(props: MatchedPlaceProps): JSX.Element {
  const [place, setPlace] = createSignal<'commands' | 'moves' | null>(null);
  const close = () => setPlace(null);
  const finished = () => props.match.stage === 'finished';
  const menuOpen = () => place() === 'commands' && !finished();
  const openMenu = () => setPlace('commands');
  const openMoves = () => setPlace('moves');
  const playing = () =>
    props.match.stage === 'playing' || (finished() && !props.reveal);
  return (
    <>
      <Switch>
        <Match when={props.match.stage === 'setup'}>
          <PrivateSetupPlace
            match={props.match}
            game={props.game}
            onMenu={openMenu}
          />
        </Match>
        <Match when={place() === 'moves'}>
          <MultiplayerMovesView
            game={props.game}
            match={props.match}
            notices={<MatchNotices match={props.match} />}
            status={<BoardStatus match={props.match} game={props.game} />}
            onClose={close}
          />
        </Match>
        <Match when={playing()}>
          <PlayPlace
            match={props.match}
            game={props.game}
            menuOpen={menuOpen()}
            onMenu={openMenu}
            onMoves={openMoves}
          />
        </Match>
        <Match when={finished() && props.game.matchId} keyed>
          <ResultPlace
            match={props.match}
            game={props.game}
            onMoves={openMoves}
          />
        </Match>
      </Switch>
      <MultiplayerCommandsView
        visible={menuOpen()}
        stage={props.match.stage}
        game={props.game}
        commands={props.match.commands}
        onMoves={openMoves}
        onClose={close}
        canCommand={canCommand(props.match) && !props.game.newOpponent}
      />
    </>
  );
}

/**
 * The setup of finding an opponent: why there is nothing to do yet
 * (loading, unavailable, denied), or the search's own setup.
 */
export function MatchmakingSetupView(props: {
  readonly match: Props;
}): JSX.Element {
  return (
    <Switch fallback={<StatusPlace match={props.match} />}>
      <Match when={props.match.stage === 'idle'}>
        <FindPlace match={props.match} />
      </Match>
      <Match when={props.match.stage === 'searching' && props.match.search}>
        <SearchingPlace match={props.match} />
      </Match>
    </Switch>
  );
}

export function MatchmakingPlayView(props: {
  readonly match: Props;
}): JSX.Element {
  const reveal = useResultReveal(
    () => props.match.stage === 'finished',
    () => props.match.confirming !== null
  );
  return (
    <KeepBoardInView>
      <Switch fallback={<MatchmakingSetupView match={props.match} />}>
        <Match when={props.match.stage === 'searching' && props.match.search}>
          <SearchingPlace match={props.match} />
        </Match>
        <Match when={props.match.game}>
          {(game) => (
            <SeatReportContext
              value={() => ({
                opponents: game().reportable,
                online: props.match.online,
                devicePending: !!props.match.devicePending,
                onReport: props.match.commands.report,
              })}
            >
              <MatchedPlace
                match={props.match}
                game={game()}
                reveal={reveal()}
              />
            </SeatReportContext>
          )}
        </Match>
      </Switch>
    </KeepBoardInView>
  );
}

/** Setup or Play, as the stage says, with the confirmation: for stories and tests. */
export function MatchmakingScreenView(props: Props): JSX.Element {
  return (
    <>
      <Show
        when={multiplayerPlaying(props.stage)}
        fallback={<MatchmakingSetupView match={props} />}
      >
        <MatchmakingPlayView match={props} />
      </Show>
      <MatchmakingConfirmView match={props} />
      <Show when={props.commandDenial}>
        {(denial) => (
          <Refusal
            denial={denial()}
            visible={true}
            onDismiss={() => props.onDismissCommandDenial?.()}
          />
        )}
      </Show>
    </>
  );
}
