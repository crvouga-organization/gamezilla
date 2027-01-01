import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import type { JSX } from '@solidjs/web';
import { Show, useContext } from 'solid-js';
import { createPlayClock, PlayClock, PlayPosition } from './game-clock/index';
import { MatchTerms } from './game-facts/index';
import { ResultScope } from './game-result/index';
import {
  BoardHelp,
  BoardMoves,
  GameScreen,
  type MoveMenuProps,
  playPolicy,
} from './game-screen/index';
import { GameSection } from './game-section/index';
import { Versus, type VersusRound } from './game-stage-overlay/index';
import { CurrentGame } from './game-tile/index';
import { useOwnReview } from './game-watching/index';

export type { SessionPosition } from './game-board-stage/index';
export { useResultReveal } from './game-session-layout/game-result-dialog';

type Topic =
  | { topic: 'standings' | 'private-setup' | 'match-moves' | 'session-moves' }
  | { topic: 'progress'; subject: JSX.Element };
const chapters = {
  standings: { testid: 'profile-match-leaderboard' },
  'private-setup': undefined,
  'session-moves': {
    component: 'GameSessionReview',
    testid: 'game-session-record',
  },
  'match-moves': undefined,
  progress: { testid: 'puzzle-attempt-panel' },
};
function chapterName(request: Topic): JSX.Element {
  if (request.topic === 'progress') return request.subject;
  if (request.topic === 'standings') return <Trans>Match leaderboard</Trans>;
  if (request.topic === 'private-setup') return <Trans>Private setups</Trans>;
  return <Trans>Moves</Trans>;
}
/** Associate supplemental information with its topic in the current game. */
export function GameInformation(
  props:
    | (Topic & { children: JSX.Element })
    | (MoveMenuProps & { topic: 'move-history' })
): JSX.Element {
  return (
    <Show
      when={props.topic === 'move-history' ? props : undefined}
      fallback={
        <Show when={props.topic !== 'move-history' ? props : undefined}>
          {(chapter) => <GameChapter {...chapter()} />}
        </Show>
      }
    >
      {(menu) => <BoardMoves {...menu()} />}
    </Show>
  );
}
function GameChapter(props: Topic & { children: JSX.Element }): JSX.Element {
  return (
    <GameSection
      title={chapterName(props)}
      description={
        props.topic === 'private-setup' ? (
          <Trans>
            Each side chooses a private setup before the first move.
          </Trans>
        ) : undefined
      }
      dataSet={chapters[props.topic]}
    >
      {props.children}
    </GameSection>
  );
}

type Play =
  | {
      activity: 'play';
      preparing?: boolean | undefined;
      mode: 'vs-human' | 'vs-bot';
      name: JSX.Element;
      facts: JSX.Element;
    }
  | { activity: 'result' | 'lesson'; name: JSX.Element; facts: JSX.Element }
  | { activity: 'record' }
  | {
      activity: 'puzzle';
      objective?: string | undefined;
      name: JSX.Element;
      facts: JSX.Element;
      attempt: {
        id: string;
        sourceId: string;
        packRevisionId?: string | null | undefined;
      };
      place: string;
    }
  | {
      activity: 'match';
      stage: string;
      name: JSX.Element;
      clock: string | undefined;
      target: string | undefined;
      /** Whether the match moves ratings; only explicit rated games count. */
      stakes?: 'casual' | 'rated' | undefined;
    }
  | { activity: 'study'; name: JSX.Element; finish: () => void }
  | {
      activity: 'practice';
      /** One-based retry move when practice was opened from a replay. */
      startMove?: number | undefined;
      review: () => void;
    };

const STATIC_ROUTES = {
  result: 'game-session-result',
  record: 'game-session-stage-moves',
  lesson: 'game-lesson',
  puzzle: 'puzzle-pack-stage',
  study: 'chess-study',
  practice: 'connect-four-practice',
} as const;
function playRoute(request: Play): string {
  if (request.activity === 'play') return `${request.mode}-play`;
  if (request.activity === 'match') return `matchmaking-${request.stage}`;
  return STATIC_ROUTES[request.activity];
}
function playTitle(req: Play): JSX.Element {
  if (req.activity === 'record') return <Trans>Moves</Trans>;
  if (req.activity === 'practice') return <Trans>Practice vs bot</Trans>;
  return req.name;
}
function playSource(req: Play) {
  if (req.activity === 'result') return { activity: 'result' };
  if (req.activity === 'match')
    return { testid: 'multiplayer-screen', stage: req.stage };
  if (req.activity === 'puzzle')
    return {
      testid: 'content-attempt',
      attemptid: req.attempt.id,
      sourceid: req.attempt.sourceId,
      packrevisionid: req.attempt.packRevisionId ?? '',
      place: req.place,
    };
  return undefined;
}
function factsFor(request: Play): JSX.Element {
  if (request.activity === 'match')
    return (
      <MatchTerms
        clock={request.clock}
        target={request.target}
        stakes={request.stakes}
      />
    );
  return 'facts' in request ? request.facts : undefined;
}
function nextTask(request: Play): JSX.Element {
  if (request.activity === 'practice')
    return (
      <Action
        scope="item"
        purpose="alternative"
        label={
          request.startMove === undefined ? (
            <Trans>Done</Trans>
          ) : (
            <Trans>Replay</Trans>
          )
        }
        run={request.review}
        dataSet={{ testid: 'rematch-exit' }}
      />
    );
  if (request.activity === 'study')
    return (
      <Action
        scope="item"
        purpose="alternative"
        label={<Trans>Done</Trans>}
        run={request.finish}
      />
    );
  return undefined;
}
const MATCH_HELP_STAGES = new Set(['playing', 'finished']);
type ActivityProps = Play & {
  children: JSX.Element;
  boardMenu?: JSX.Element;
  pending?: JSX.Element;
};

/** Organize the current activity according to the game and phase of play. */
export function GameActivity(props: ActivityProps): JSX.Element {
  const clock = createPlayClock(() =>
    props.activity === 'match' ? props.clock : undefined
  );
  return (
    <PlayClock value={clock}>
      <ActivityScreen {...props} />
    </PlayClock>
  );
}

function ActivityScreen(props: ActivityProps): JSX.Element {
  const game = useContext(CurrentGame);
  const plan = () => playPolicy(props.activity, game?.());
  useOwnReview(() => props.activity === 'record');
  return (
    <GameScreen
      screenId={playRoute(props)}
      boardMenu={
        <>
          <Show
            when={
              props.activity === 'puzzle' ||
              props.activity === 'practice' ||
              props.activity === 'result' ||
              (props.activity === 'play' && !props.preparing) ||
              (props.activity === 'match' && MATCH_HELP_STAGES.has(props.stage))
            }
          >
            <BoardHelp
              objective={
                props.activity === 'puzzle' ? props.objective : undefined
              }
            />
          </Show>
          {props.boardMenu}
        </>
      }
      title={playTitle(props)}
      keepTitle={plan().retain}
      headingRoom={plan().headingRoom}
      subtitle={
        props.activity === 'practice' && props.startMove !== undefined ? (
          <Trans>From move {props.startMove} · Game unchanged</Trans>
        ) : undefined
      }
      actions={nextTask(props)}
      facts={factsFor(props)}
      dataSet={playSource(props)}
    >
      <FixedStageShell pending={props.pending}>
        {props.children}
      </FixedStageShell>
    </GameScreen>
  );
}
type Guidance = {
  objective: JSX.Element;
  explanation: JSX.Element;
  children: JSX.Element;
  commands: JSX.Element;
  primaryAction?: JSX.Element;
  controlsCovered?: boolean | undefined;
  task: 'study' | 'lesson';
};
export function GuidedPlay(props: Guidance): JSX.Element {
  const { t } = useLingui();
  return (
    <GameBoardTemplate
      deferStage={props.task === 'study'}
      companion={props.objective}
      primaryAction={props.primaryAction}
      controlsCovered={props.controlsCovered}
      actions={
        <>
          {props.commands}
          <StageDetails
            task="seek"
            label={props.task === 'lesson' ? t`How it works` : t`My lines`}
            testId={
              props.task === 'lesson' ? 'practice-details' : 'study-lines'
            }
          >
            {props.explanation}
          </StageDetails>
        </>
      }
    >
      <GameBoardSurface>{props.children}</GameBoardSurface>
    </GameBoardTemplate>
  );
}

import { createScreenSlot } from '@platform/ui-client/screen-slot';
import {
  type MatchPosition,
  matchData,
  playfieldPlan,
  type SessionPosition,
  sessionData,
} from './game-board-stage/index';
import {
  FixedStageShell,
  GameBoardSurface,
  GameBoardTemplate,
  StageDetails,
  useBoardReady,
} from './game-session-layout/fixed-game-session';

type PlayfieldKind =
  | 'square-grid'
  | 'card-table'
  | 'board-and-rack'
  | 'board-and-reserves'
  | 'arena';
type ContestBoard = {
  readonly versus?: VersusRound | undefined;
  participants: number;
  players: JSX.Element;
  field?: PlayfieldKind | undefined;
  feedback?: JSX.Element;
} & (
  | {
      source: 'session';
      state: SessionPosition | undefined;
      operations: JSX.Element;
      preparation?: JSX.Element;
    }
  | {
      source: 'match';
      state?: MatchPosition | undefined;
      preparation?: JSX.Element;
    }
);
type Arena =
  | ContestBoard
  | {
      source: 'search';
      participants: number;
      players: JSX.Element;
      field?: PlayfieldKind | undefined;
      overlay?: JSX.Element | undefined;
    }
  | { source: 'practice' }
  | { source: 'puzzle'; rules: JSX.Element };
function boardData(arena: Arena) {
  if (arena.source === 'session') return sessionData(arena.state);
  return arena.source === 'match' ? matchData(arena.state) : undefined;
}
function awaitedBoard(arena: Arena) {
  const kind = arena.source === 'search' ? undefined : boardKind(arena);
  return kind === undefined ? undefined : { playfield: kind };
}
function boardKind(arena: Arena) {
  if (arena.source === 'puzzle') return 'puzzle' as const;
  return arena.source === 'practice' ? undefined : arena.field;
}
function participants(arena: Arena): JSX.Element {
  if (arena.source === 'puzzle') return arena.rules;
  return arena.source === 'practice' ? undefined : arena.players;
}
/** Present the active position with the instructions supplied by its play session. */
export function Playfield(
  props: Arena & { children: JSX.Element }
): JSX.Element {
  const preparation = createScreenSlot(() =>
    'preparation' in props ? props.preparation : undefined
  );
  const ready = useBoardReady(() => props.source === 'match');
  const plan = () => playfieldPlan(boardKind(props));
  const position = {
    id: () =>
      props.source === 'session'
        ? props.state?.roundId
        : props.source === 'match'
          ? props.state?.id
          : undefined,
    daily: () => props.source === 'match' && props.state?.daily === true,
  };
  return (
    <GameBoardSurface
      seatCount={'participants' in props ? props.participants : undefined}
      viewportFit={plan().fit}
      workspace={plan().workspace}
      dataSet={{
        ...boardData(props),
        ...(preparation.present() ? undefined : awaitedBoard(props)),
      }}
      players={participants(props)}
      overlay={
        props.source === 'search' ? (
          props.overlay
        ) : 'versus' in props ? (
          <Versus round={props.versus} />
        ) : undefined
      }
      feedback={'feedback' in props ? props.feedback : undefined}
      tools={props.source === 'session' ? props.operations : undefined}
    >
      <Show
        when={preparation.present()}
        fallback={
          <Show when={ready()}>
            <PlayPosition value={position}>{props.children}</PlayPosition>
          </Show>
        }
      >
        {preparation.content()}
      </Show>
    </GameBoardSurface>
  );
}

type Round =
  | {
      task: 'play';
      mode: 'vs-human' | 'vs-bot';
      phase: string;
      canFlip: boolean;
      companion: JSX.Element;
    }
  | {
      task: 'review';
      phase: string;
      companion: JSX.Element;
      turnExplained: boolean;
      lookup: JSX.Element;
      next: JSX.Element;
    }
  | {
      task: 'result';
      resultCommands?: JSX.Element;
      boardFirst?: boolean;
      phase: string;
      companion: JSX.Element;
      outcome: JSX.Element;
      next: JSX.Element;
    }
  | { task: 'match'; canFlip: boolean }
  | { task: 'match-review'; next: JSX.Element }
  | { task: 'search' }
  | {
      task: 'match-result';
      outcome: JSX.Element;
      next: JSX.Element;
      resultCommands?: JSX.Element;
      controlsCovered?: boolean;
    }
  | { task: 'preparation'; phase?: string }
  | { task: 'practice' }
  | {
      task: 'puzzle';
      companion: JSX.Element;
      outcome: JSX.Element;
      next: JSX.Element;
      progress: JSX.Element;
      packComplete: boolean;
      acknowledged: boolean;
      onAcknowledge: (acknowledged: boolean) => void;
    };
type Session = Round & {
  children: JSX.Element;
  notices?: JSX.Element;
  status?: JSX.Element;
  commands: JSX.Element;
  history?: JSX.Element;
  seats?: number | undefined;
};
function boardFirst(round: Round) {
  return round.task === 'result' && round.boardFirst === true;
}
function taskMark(round: Round) {
  if (round.task === 'match') return { 'can-flip': String(round.canFlip) };
  if (round.task === 'search') return { 'match-search': 'true' };
  if (round.task === 'puzzle') return { 'puzzle-attempt': 'true' };
  if (!('phase' in round)) return undefined;
  const table = {
    component: 'GameSessionContent',
    testid: 'game-session-content',
    phase: round.phase,
  };
  if (boardFirst(round)) return { ...table, 'bot-result': 'true' };
  if (round.task !== 'play') return table;
  return {
    ...table,
    component: round.mode === 'vs-human' ? table.component : 'PlayBotsContent',
    'can-flip': String(round.canFlip),
  };
}
function sessionActivity(round: Round) {
  if (round.task === 'review' || round.task === 'practice') return undefined;
  if (round.task === 'puzzle') return 'puzzle' as const;
  return 'phase' in round ? ('play' as const) : ('match' as const);
}
function historyContent(request: Session, label: string): JSX.Element {
  if (request.task !== 'review') return request.history;
  return (
    <>
      {request.history}
      <StageDetails label={label} task="seek" testId="game-session-go-to-move">
        {request.lookup}
      </StageDetails>
    </>
  );
}

function resultActions(round: Round): JSX.Element {
  if (round.task === 'puzzle') return round.progress;
  return 'resultCommands' in round ? round.resultCommands : undefined;
}

/** Coordinate the current task, turn feedback, commands, review and result for one session. */
export function PlaySession(props: Session): JSX.Element {
  return (
    <ResultScope>
      <SessionBoard {...props} />
    </ResultScope>
  );
}

function SessionBoard(props: Session): JSX.Element {
  const { t } = useLingui();
  return (
    <GameBoardTemplate
      activity={sessionActivity(props)}
      preparing={props.task === 'preparation'}
      deferBoard={props.task === 'preparation' || props.task === 'play'}
      controlsCovered={props.task === 'match-result' && props.controlsCovered}
      seatCount={props.seats}
      dataSet={taskMark(props)}
      status={props.status}
      statusSpokenOnly={props.task === 'review' && props.turnExplained}
      notices={props.notices}
      history={historyContent(props, t`Go to move`)}
      companion={'companion' in props ? props.companion : undefined}
      primaryAction={'next' in props ? props.next : undefined}
      detailsOnly={boardFirst(props)}
      primaryInResultOnly={props.task === 'puzzle'}
      actions={props.commands}
      sheet={'outcome' in props ? props.outcome : undefined}
      sheetActions={resultActions(props)}
      dismissOnBackdrop={props.task !== 'puzzle'}
      dialogLabel={
        props.task === 'puzzle'
          ? props.packComplete
            ? t`Pack complete`
            : t`Puzzle solved`
          : undefined
      }
      initialResultDismissed={
        props.task === 'puzzle' ? props.acknowledged : boardFirst(props)
      }
      onResultDismissedChange={(acknowledged) => {
        if (props.task === 'puzzle') props.onAcknowledge(acknowledged);
      }}
    >
      {props.children}
    </GameBoardTemplate>
  );
}

export { SessionTerms } from './game-facts/index';
export { PuzzleChallengeIntro, RoomPuzzleStage } from './room-puzzle';
export { Audience } from './spectator-indicator/index';
