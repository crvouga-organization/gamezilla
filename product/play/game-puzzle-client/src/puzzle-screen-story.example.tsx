import { Region, Section } from '@platform/ui-semantic-client/semantic-section';
import { ChessDiagram } from '@product/game-board-ui-client/fixtures/diagrams';
import { StudyPosition } from '@product/game-companion-client/review';
import type { PuzzleCompletion } from '@product/game-puzzle-shared/completion';
import type { PuzzleHistoryPly } from '@product/game-puzzle-shared/move-history';
import { DEFAULT_PUZZLE_FEED_CONFIG } from '@product/game-puzzle-shared/puzzle-feed-config';
import { resolvePuzzleNavTarget } from '@product/game-puzzle-shared/puzzle-nav';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import { createSignal } from 'solid-js';
import { fn } from 'storybook/test';
import { createJSXDecorator } from 'storybook-solidjs-vite';
import type { PuzzleBoardMarks } from './puzzle-feed-client';
import type {
  PuzzleFeedSettingsModel,
  PuzzleFeedStageScreenViewProps,
  PuzzleLineModel,
  PuzzleResultModel,
} from './puzzle-feed-play-screen-model';
import { PuzzleFeedStageScreenView } from './puzzle-feed-stage-screen-view';
import { PuzzleFeedThemesView } from './puzzle-feed-themes-view';
import { PuzzleMoveHistory } from './puzzle-move-history';
import { PuzzleReviewScreenView } from './puzzle-review-screen-view';
import type { PuzzleMoveWriting } from './use-puzzle-notation';

export const STORY_FEED_CONFIG = DEFAULT_PUZZLE_FEED_CONFIG;

const STORY_THEME_LABELS: Readonly<Record<string, string>> = {
  mate: 'Checkmate',
  mateIn2: 'Mate in 2',
  opening: 'Opening',
  sacrifice: 'Sacrifice',
  fork: 'Fork',
  pin: 'Pin',
  skewer: 'Skewer',
  discoveredAttack: 'Discovered attack',
  endgame: 'Endgame',
  middlegame: 'Middlegame',
  kingsideAttack: 'Kingside attack',
  veryLong: 'Very long',
};

const storyThemeLabel = (theme: string): string =>
  STORY_THEME_LABELS[theme] ?? theme;

export const STORY_FEED: PuzzleFeedSettingsModel = {
  status: 'ready',
  config: DEFAULT_PUZZLE_FEED_CONFIG,
  target: 1500,
  profileRating: 1500,
  matched: 1240,
  total: 3000,
  themes: {
    choices: Object.keys(STORY_THEME_LABELS),
    label: storyThemeLabel,
  },
  onChange: fn(),
};

const WRITING: PuzzleMoveWriting = {
  notation: () => 'san',
  format: (label) => label,
  moveNumber: (before, plyIndex) => {
    const fields = before.split(' ');
    const number = fields[5] ?? '1';
    if (fields[1] === 'b') return plyIndex === 0 ? `${number}…` : null;
    return `${number}.`;
  },
};

const noop = (): void => {};

export const withScreenFrame = createJSXDecorator((Story) => (
  <Section purpose="body">
    <Story />
  </Section>
));

type StoryReviewProps = {
  readonly plies: readonly PuzzleHistoryPly[];
  readonly selectedSolveIdx: number;
  readonly board: () => JSX.Element;
};

export function StoryReview(props: StoryReviewProps): JSX.Element {
  return (
    <PuzzleReviewScreenView
      status="ready"
      outcome="solved"
      puzzleRating={1702}
      onBackToLog={noop}
      board={
        <StoryReviewBoard
          plies={props.plies}
          selectedSolveIdx={props.selectedSolveIdx}
          board={props.board}
        />
      }
    />
  );
}

export function StoryReviewBoard(props: StoryReviewProps): JSX.Element {
  return (
    <StudyPosition
      ready={false}
      supportsMoveBrowsing
      scope="review"
      navigation={{
        canGoBack: props.selectedSolveIdx > 0,
        canGoForward: props.selectedSolveIdx < props.plies.length,
        onNavigate: noop,
      }}
      testId={Handles.puzzleFeedBoardFrame}
      moves={
        <PuzzleMoveHistory
          plies={props.plies}
          selectedSolveIdx={props.selectedSolveIdx}
          interactive
          writing={WRITING}
          onSeek={noop}
          nav={{
            canGoBack: props.selectedSolveIdx > 0,
            canGoForward: props.selectedSolveIdx < props.plies.length,
            onNavigate: noop,
          }}
        />
      }
    >
      {props.board()}
    </StudyPosition>
  );
}

const SETUP_POSITION =
  'rn1qkbnr/ppp2ppp/3p4/4p3/2B1P1b1/2N2N2/PPPP1PPP/R1BQK2R b KQkq - 3 4';

export const STORY_LINE = {
  start:
    'rn1qkbnr/ppp2p1p/3p2p1/4p3/2B1P1b1/2N2N2/PPPP1PPP/R1BQK2R w KQkq - 0 5',
  afterNxe5:
    'rn1qkbnr/ppp2p1p/3p2p1/4N3/2B1P1b1/2N5/PPPP1PPP/R1BQK2R b KQkq - 0 5',
  afterBxd1:
    'rn1qkbnr/ppp2p1p/3p2p1/4N3/2B1P3/2N5/PPPP1PPP/R1BbK2R w KQkq - 0 6',
  afterBxf7: 'rn1qkbnr/ppp2B1p/3p2p1/4N3/4P3/2N5/PPPP1PPP/R1BbK2R b KQkq - 0 6',
  afterKe7: 'rn1q1bnr/ppp1kB1p/3p2p1/4N3/4P3/2N5/PPPP1PPP/R1BbK2R w KQ - 1 7',
  mate: 'rn1q1bnr/ppp1kB1p/3p2p1/3NN3/4P3/8/PPPP1PPP/R1BbK2R b KQ - 2 7',
  wrong:
    'rn1qkbnr/ppp2p1p/3p2p1/3Np3/2B1P1b1/5N2/PPPP1PPP/R1BQK2R b KQkq - 1 5',
} as const;

export const STORY_PLIES: readonly PuzzleHistoryPly[] = [
  { plyIndex: 0, solveIdxAfter: 1, label: 'g6', before: SETUP_POSITION },
  { plyIndex: 1, solveIdxAfter: 2, label: 'Nxe5', before: STORY_LINE.start },
  {
    plyIndex: 2,
    solveIdxAfter: 3,
    label: 'Bxd1',
    before: STORY_LINE.afterNxe5,
  },
  {
    plyIndex: 3,
    solveIdxAfter: 4,
    label: 'Bxf7+',
    before: STORY_LINE.afterBxd1,
  },
  { plyIndex: 4, solveIdxAfter: 5, label: 'Ke7', before: STORY_LINE.afterBxf7 },
  { plyIndex: 5, solveIdxAfter: 6, label: 'Nd5#', before: STORY_LINE.afterKe7 },
];

export type StoryPuzzleBoardProps = {
  readonly position: string;
  readonly testId: string;
  readonly marks?: PuzzleBoardMarks | undefined;
  readonly lastAction?: string | null | undefined;
};

export function StoryPuzzleBoard(props: StoryPuzzleBoardProps): JSX.Element {
  return (
    <ChessDiagram
      fen={props.position}
      marks={props.marks}
      testId={props.testId}
    />
  );
}

export type PuzzleScene = {
  readonly fen: string;
  readonly marks?: PuzzleBoardMarks;
  readonly plies: number;
  readonly selected?: number;
  readonly lastAction?: string;
};

export const STORY_SOLVED: PuzzleCompletion = {
  outcome: 'solved',
  ratingBefore: 1500,
  ratingAfter: 1516,
  delta: 16,
  streak: 3,
  puzzleRating: 1702,
  rated: true,
};

function isPuzzleScene(value: unknown): value is PuzzleScene {
  if (typeof value !== 'object' || value === null) return false;
  return (
    'fen' in value &&
    typeof value.fen === 'string' &&
    'plies' in value &&
    typeof value.plies === 'number'
  );
}

const SOLVING_SCENE: PuzzleScene = {
  fen: STORY_LINE.start,
  plies: 1,
  lastAction: 'g7g6',
};

export const STORY_NO_RESULT: PuzzleResultModel = {
  completion: null,
  displayRating: 0,
  provisional: false,
  puzzleRating: 1702,
  themes: ['mate', 'opening', 'sacrifice'],
};

export const STORY_RESULT: PuzzleResultModel = {
  ...STORY_NO_RESULT,
  completion: STORY_SOLVED,
  displayRating: STORY_SOLVED.ratingAfter,
};

export function storyLine(args: {
  readonly count: number;
  readonly selected?: number | undefined;
  readonly awaiting?: boolean | undefined;
}): PuzzleLineModel {
  const selected = args.selected ?? args.count;
  return {
    plies: STORY_PLIES.slice(0, args.count),
    selectedSolveIdx: selected,
    interactive: true,
    awaiting: args.awaiting === true,
    writing: WRITING,
    nav: {
      canGoBack: selected > 0,
      canGoForward: selected < args.count,
      onNavigate: noop,
    },
    onSeek: noop,
  };
}

export const PUZZLE_PLAY_STORY_CONTROLS_EXCLUDE = [
  'companion',
  'speaker',
  'legend',
  'board',
  'line',
  'result',
  'share',
  'probe',
  'overlay',
] as const;

export type PuzzlePlayStoryArgs = PuzzleFeedStageScreenViewProps;

export { PuzzleFeedStageScreenView, type PuzzleFeedStageScreenViewProps };

export const PUZZLE_PLAY_STORY_ARGS: PuzzleFeedStageScreenViewProps = {
  supportsMoveBrowsing: true,
  statusKind: 'started',
  solverSide: 'White',
  companion: {
    message: 'Something on the board is undefended.',
    contextKey: 'start',
  },
  elapsedMs: 12_000,
  spectator: false,
  allowanceLabel: '',
  ratingChange: null,
  line: storyLine({ count: 1, awaiting: true }),
  status: 'solving',
  hintStage: 'none',
  canGoForward: false,
  onHint: fn(),
  onSolution: fn(),
  onRetry: fn(),
  onSkip: fn(),
  onNext: fn(),
  themeLabel: storyThemeLabel,
  result: STORY_NO_RESULT,
  share: { onShare: fn() },
};

const LINE_ACTIONS = ['g7g6', 'f3e5', 'g4d1', 'c4f7', 'e8e7', 'c3d5'];

function useStoryReview(scene: () => PuzzleScene) {
  const [seek, setSeek] = createSignal<number | null>(null);
  const selected = () => seek() ?? scene().selected ?? scene().plies;
  function line(awaiting: boolean): PuzzleLineModel {
    const count = scene().plies;
    const initial = storyLine({ count, selected: selected(), awaiting });
    if (count !== STORY_PLIES.length) return initial;
    return {
      ...initial,
      onSeek: setSeek,
      nav: {
        ...initial.nav,
        canGoBack: selected() > 1,
        onNavigate: (intent) => {
          const target = resolvePuzzleNavTarget({
            intent,
            solveIdx: selected(),
            firstSolveIdx: 1,
            furthestSolveIdx: count,
          });
          if (target !== null) setSeek(target);
        },
      },
    };
  }
  return {
    line,
    position: () =>
      seek() === null
        ? scene().fen
        : (STORY_PLIES[selected()]?.before ?? STORY_LINE.mate),
    lastAction: () =>
      seek() === null ? scene().lastAction : LINE_ACTIONS[selected() - 1],
    canGoForward: () => selected() < scene().plies,
  };
}

function StoryPuzzlePlay(props: {
  readonly args: PuzzleFeedStageScreenViewProps;
  readonly scene: PuzzleScene;
  readonly Board: (props: StoryPuzzleBoardProps) => JSX.Element;
}): JSX.Element {
  const Board = props.Board;
  const review = useStoryReview(() => props.scene);
  return (
    <PuzzleFeedStageScreenView
      supportsMoveBrowsing={props.args.supportsMoveBrowsing}
      statusKind={props.args.statusKind}
      solverSide={props.args.solverSide}
      correct={props.args.correct}
      companion={props.args.companion}
      companionResolving={props.args.companionResolving}
      speaker={props.args.speaker}
      elapsedMs={props.args.elapsedMs}
      spectator={props.args.spectator}
      allowanceLabel={props.args.allowanceLabel}
      ratingChange={props.args.ratingChange}
      legend={props.args.legend}
      status={props.args.status}
      hintStage={props.args.hintStage}
      ideaShown={props.args.ideaShown}
      helped={props.args.helped}
      canGoForward={
        props.scene.plies === STORY_PLIES.length
          ? review.canGoForward()
          : props.args.canGoForward
      }
      onHint={props.args.onHint}
      onSolution={props.args.onSolution}
      onRetry={props.args.onRetry}
      onSkip={props.args.onSkip}
      onNext={props.args.onNext}
      themeLabel={props.args.themeLabel}
      result={props.args.result}
      share={props.args.share}
      probe={props.args.probe}
      overlay={props.args.overlay}
      line={review.line(props.args.status === 'solving')}
      board={() => (
        <Board
          position={review.position()}
          testId="puzzle-feed-board"
          marks={props.scene.marks}
          lastAction={review.lastAction() ?? null}
        />
      )}
    />
  );
}

export function renderPuzzlePlayScene(
  args: PuzzleFeedStageScreenViewProps,
  context: { readonly parameters: Record<string, unknown> },
  Board: (props: StoryPuzzleBoardProps) => JSX.Element
): JSX.Element {
  const declared = context.parameters['puzzleScene'];
  const scene = isPuzzleScene(declared) ? declared : SOLVING_SCENE;
  return <StoryPuzzlePlay args={args} scene={scene} Board={Board} />;
}

export function StoryFeedThemes(props: {
  themes: PuzzleFeedSettingsModel['themes'];
}): JSX.Element {
  const [config, setConfig] = createSignal(STORY_FEED.config);
  return (
    <Region purpose="workspace">
      <PuzzleFeedThemesView
        feed={{
          ...STORY_FEED,
          config: config(),
          themes: props.themes,
          onChange: (patch) => setConfig((old) => ({ ...old, ...patch })),
        }}
      />
    </Region>
  );
}
