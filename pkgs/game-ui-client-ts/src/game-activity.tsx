import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import type { JSX } from '@solidjs/web';
import { Show, useContext } from 'solid-js';
import { GameFact, GameFacts } from './game-facts/index';
import { GameScreen, playPolicy } from './game-screen/index';
import { GameSection } from './game-section/index';
import { CurrentGame } from './game-tile/index';

export { useResultReveal } from './game-session-layout/game-result-dialog';

type Topic =
  | {
      topic:
        | 'standings'
        | 'rules'
        | 'private-setup'
        | 'match-moves'
        | 'session-moves';
    }
  | { topic: 'progress'; subject: JSX.Element };
const chapters = {
  standings: { testid: 'profile-match-leaderboard' },
  rules: { testid: 'game-session-setup-options' },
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
  return {
    rules: <Trans>Options</Trans>,
    standings: <Trans>Match leaderboard</Trans>,
    'match-moves': <Trans>Moves</Trans>,
    'session-moves': <Trans>Moves</Trans>,
    'private-setup': <Trans>Private setups</Trans>,
  }[request.topic];
}
/** Associate supplemental information with its topic in the current game. */
export function GameInformation(
  props: Topic & { children: JSX.Element }
): JSX.Element {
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
      mode: 'vs-human' | 'vs-bot';
      name: JSX.Element;
      facts: JSX.Element;
    }
  | { activity: 'result' | 'lesson'; name: JSX.Element; facts: JSX.Element }
  | { activity: 'record' }
  | {
      activity: 'puzzle';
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
    }
  | { activity: 'study'; name: JSX.Element; finish: () => void }
  | { activity: 'practice'; startMove: number; review: () => void };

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
      <GameFacts>
        <GameFact label={<Trans>Rated</Trans>} />
        <Show
          when={request.clock}
          fallback={
            <Show when={request.target}>
              {(target) => (
                <GameFact label={target()} testId="multiplayer-target" />
              )}
            </Show>
          }
        >
          {(clock) => (
            <GameFact label={clock()} testId="multiplayer-time-control" />
          )}
        </Show>
      </GameFacts>
    );
  return 'facts' in request ? request.facts : undefined;
}
function nextTask(request: Play): JSX.Element {
  switch (request.activity) {
    case 'practice':
      return (
        <Action
          scope="item"
          purpose="alternative"
          label={<Trans>Replay</Trans>}
          run={request.review}
          dataSet={{ testid: 'rematch-exit' }}
        />
      );
    case 'study':
      return (
        <Action
          scope="item"
          purpose="alternative"
          label={<Trans>Done</Trans>}
          run={request.finish}
        />
      );
    default:
      return undefined;
  }
}
/** Organize the current activity according to the game and phase of play. */
export function GameActivity(
  props: Play & { children: JSX.Element }
): JSX.Element {
  const game = useContext(CurrentGame);
  const plan = () => playPolicy(props.activity, game?.());
  return (
    <GameScreen
      screenId={playRoute(props)}
      title={playTitle(props)}
      keepTitle={plan().retain}
      subtitle={
        props.activity === 'practice' ? (
          <Trans>From move {props.startMove} · Game unchanged</Trans>
        ) : undefined
      }
      actions={nextTask(props)}
      facts={factsFor(props)}
      dataSet={playSource(props)}
    >
      {props.children}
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
    <FixedGameSession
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
      {(information) => (
        <GameBoardStage information={information}>
          {props.children}
        </GameBoardStage>
      )}
    </FixedGameSession>
  );
}

import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import {
  createScreenSlot,
  useStageReady,
} from '@pkgs/ui-root-client-ts/screen-slot';
import { createContext, untrack } from 'solid-js';
import { GameBoardStage, playfieldPlan } from './game-board-stage/index';
import {
  FixedGameSession,
  StageDetails,
} from './game-session-layout/fixed-game-session';

const Briefing = createContext<{
  information: JSX.Element;
  deferBoard: boolean;
}>({ information: undefined, deferBoard: false });
type PlayfieldKind =
  | 'square-grid'
  | 'card-table'
  | 'board-and-rack'
  | 'board-and-reserves';
export type SessionPosition = {
  readonly position: string;
  readonly status: string;
  readonly turn: string;
  readonly outcome: string;
  readonly ply: number;
  readonly canMove: boolean;
};
type MatchPosition = {
  id: string;
  canMove: boolean;
  current: boolean;
  daily: boolean;
  revision: number;
  position: string;
  shown: string;
  outcome: string;
  reason: string;
};
type ContestBoard = {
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
function sessionData(state: SessionPosition | undefined) {
  const testid = 'game-session-public';
  if (!state) return { testid };
  return {
    testid,
    state: JSON.stringify(state),
    fen: state.position,
    status: state.status,
    turn: state.turn,
    outcome: state.outcome,
    ply: String(state.ply),
    canmove: String(state.canMove),
  };
}
function boardData(arena: Arena) {
  if (arena.source === 'session') return sessionData(arena.state);
  if (arena.source !== 'match' || !arena.state) return undefined;
  const game = arena.state;
  return {
    testid: 'multiplayer-game',
    'game-id': game.id,
    'can-move': String(game.canMove),
    'board-takes-moves': String(game.canMove && game.current),
    daily: String(game.daily),
    revision: String(game.revision),
    fen: game.position,
    'shown-position': game.shown,
    outcome: game.outcome,
    reason: game.reason,
  };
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
  const briefing = useContext(Briefing);
  const preparation = createScreenSlot(() =>
    'preparation' in props ? props.preparation : undefined
  );
  const ready = useStageReady(
    untrack(() =>
      briefing.deferBoard || props.source === 'match'
        ? 'after-controls'
        : 'immediate'
    )
  );
  const plan = () => playfieldPlan(boardKind(props));
  return (
    <GameBoardStage
      seatCount={'participants' in props ? props.participants : undefined}
      information={briefing.information}
      viewportFit={plan().fit}
      workspace={plan().workspace}
      dataSet={boardData(props)}
      players={participants(props)}
      overlay={'overlay' in props ? props.overlay : undefined}
      feedback={'feedback' in props ? props.feedback : undefined}
      tools={props.source === 'session' ? props.operations : undefined}
    >
      <Show
        when={preparation.present()}
        fallback={<Show when={ready()}>{props.children}</Show>}
      >
        {preparation.content()}
      </Show>
    </GameBoardStage>
  );
}

type Round =
  | {
      task: 'play';
      mode: 'vs-human' | 'vs-bot';
      phase: string;
      canFlip: boolean;
      companion: JSX.Element;
      review: (() => void) | undefined;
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
      phase: string;
      companion: JSX.Element;
      outcome: JSX.Element;
      next: JSX.Element;
    }
  | { task: 'match'; canFlip: boolean; review: (() => void) | undefined }
  | { task: 'search' }
  | { task: 'match-result'; outcome: JSX.Element; next: JSX.Element }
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
function sessionMark(session: Session) {
  const mark = taskMark(session);
  if ((session.seats ?? 0) < 3) return mark;
  return { ...mark, 'seats-3plus': 'true' };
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
  if (round.task !== 'play') return table;
  return {
    ...table,
    component: round.mode === 'vs-human' ? table.component : 'PlayBotsContent',
    'can-flip': String(round.canFlip),
  };
}
function moveAccess(round: Round) {
  if (!('review' in round) || !round.review) return undefined;
  const testId =
    round.task === 'match'
      ? 'multiplayer-all-moves'
      : round.mode === 'vs-human'
        ? 'game-session-all-moves'
        : 'play-bots-all-moves';
  return { testId, label: <Trans>All moves</Trans>, onPress: round.review };
}
function sessionActivity(round: Round) {
  if (round.task === 'puzzle') return 'puzzle' as const;
  if (
    round.task === 'match' ||
    round.task === 'match-result' ||
    round.task === 'search'
  )
    return 'match' as const;
  if (round.task === 'play' || round.task === 'result') return 'play' as const;
  return round.task === 'preparation' && round.phase !== undefined
    ? ('play' as const)
    : undefined;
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

/** Coordinate the current task, turn feedback, commands, review and result for one session. */
export function PlaySession(props: Session): JSX.Element {
  const { t } = useLingui();
  return (
    <FixedGameSession
      activity={sessionActivity(props)}
      dataSet={sessionMark(props)}
      status={props.status}
      statusSpokenOnly={props.task === 'review' && props.turnExplained}
      notices={props.notices}
      history={historyContent(props, t`Go to move`)}
      allMoves={moveAccess(props)}
      companion={'companion' in props ? props.companion : undefined}
      primaryAction={'next' in props ? props.next : undefined}
      primaryInResultOnly={props.task === 'puzzle'}
      actions={props.commands}
      sheet={'outcome' in props ? props.outcome : undefined}
      sheetActions={props.task === 'puzzle' ? props.progress : undefined}
      dismissOnBackdrop={props.task !== 'puzzle'}
      dialogLabel={
        props.task === 'puzzle'
          ? props.packComplete
            ? t`Pack complete`
            : t`Puzzle solved`
          : undefined
      }
      initialResultDismissed={
        props.task === 'puzzle' ? props.acknowledged : undefined
      }
      onResultDismissedChange={(acknowledged) => {
        if (props.task === 'puzzle') props.onAcknowledge(acknowledged);
      }}
    >
      {(information) => (
        <Briefing
          value={{
            information,
            deferBoard: props.task === 'preparation' || props.task === 'play',
          }}
        >
          {props.children}
        </Briefing>
      )}
    </FixedGameSession>
  );
}
/** Keep the play session available while its initial position is being prepared. */
export function PendingPlayfield(props: {
  preparation?: JSX.Element;
}): JSX.Element {
  const information = useContext(Briefing);
  return (
    <>
      {information.information}
      {props.preparation}
    </>
  );
}

export { SessionTerms } from './game-facts/index';
export { RoomPuzzleStage } from './room-puzzle';
export { Audience } from './spectator-indicator/index';
