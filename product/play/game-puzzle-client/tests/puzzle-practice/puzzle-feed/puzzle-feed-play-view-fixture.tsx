import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { Observation } from '@platform/ui-evidence-client/testing';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import type {
  PuzzleFeedSettingsModel,
  PuzzleFeedSetupViewProps,
  PuzzleFeedStageScreenViewProps,
} from '@product/game-puzzle-client/puzzle-feed-play-screen-model';
import { PuzzleFeedSetupView } from '@product/game-puzzle-client/puzzle-feed-setup-view';
import { PuzzleFeedStageScreenView } from '@product/game-puzzle-client/puzzle-feed-stage-screen-view';
import { DEFAULT_PUZZLE_FEED_CONFIG } from '@product/game-puzzle-shared/puzzle-feed-config';
import { mergeProps } from '@solidjs/web';

export const none = (): void => undefined;

export const FEED: PuzzleFeedSettingsModel = {
  status: 'ready',
  config: DEFAULT_PUZZLE_FEED_CONFIG,
  target: 1500,
  profileRating: 1500,
  matched: 12,
  total: 40,
  themes: {
    choices: ['mate', 'fork', 'pin'],
    label: (theme) => theme.toUpperCase(),
  },
  onChange: none,
};

const PLIES = [
  { plyIndex: 0, solveIdxAfter: 1, label: 'g6', before: 'b' },
  { plyIndex: 1, solveIdxAfter: 2, label: 'Nxe5', before: 'w' },
];

export const VIEW: PuzzleFeedStageScreenViewProps = {
  supportsMoveBrowsing: true,
  statusKind: 'started',
  solverSide: 'White',
  companion: { message: 'Something on the board is undefended.' },
  elapsedMs: 12_000,
  spectator: false,
  allowanceLabel: '',
  ratingChange: null,
  line: {
    plies: PLIES,
    selectedSolveIdx: 2,
    interactive: true,
    awaiting: true,
    writing: {
      notation: () => 'san',
      format: (label) => label,
      moveNumber: () => null,
    },
    nav: { canGoBack: true, canGoForward: false, onNavigate: none },
    onSeek: none,
  },
  status: 'solving',
  hintStage: 'none',
  canGoForward: false,
  onHint: none,
  onSolution: none,
  onRetry: none,
  onSkip: none,
  onNext: none,
  themeLabel: (theme) => theme.toUpperCase(),
  result: {
    completion: null,
    displayRating: 0,
    provisional: false,
    puzzleRating: 1702,
    themes: ['mate'],
  },
  share: { onShare: none },
  board: () => <Observation testId="board">board</Observation>,
};

export const SOLVED: Partial<PuzzleFeedStageScreenViewProps> = {
  statusKind: 'solved',
  status: 'solved',
  ratingChange: 16,
  result: {
    completion: {
      outcome: 'solved',
      stars: 3,
      ratingBefore: 1500,
      ratingAfter: 1516,
      delta: 16,
      streak: 3,
      puzzleRating: 1702,
      rated: true,
    },
    displayRating: 1516,
    provisional: false,
    puzzleRating: 1702,
    themes: ['mate'],
  },
};

const STILL = {
  clock: { now: () => 0 },
  timers: {
    setTimeout: () => 0,
    clearTimeout: none,
    setInterval: () => 0,
    clearInterval: none,
  },
};

const SETUP: PuzzleFeedSetupViewProps = {
  stage: 'ready',
  feed: FEED,
  allowanceLabel: '',
  onStart: none,
  onIncludeAllPuzzles: none,
};

export function mount(
  view: () => ReturnType<typeof PuzzleFeedSetupView>,
  width: number
) {
  renderWithI18n(() => (
    <ClockProvider clock={STILL.clock} timers={STILL.timers}>
      <TaskContext scope="task" viewport={{ width, height: 844 }}>
        {view()}
      </TaskContext>
    </ClockProvider>
  ));
}

export function mountPlay(
  overrides: Partial<PuzzleFeedStageScreenViewProps> = {},
  width = 390
): void {
  const state = mergeProps(VIEW, overrides);
  mount(
    () => (
      <PuzzleFeedStageScreenView
        supportsMoveBrowsing={state.supportsMoveBrowsing}
        statusKind={state.statusKind}
        solverSide={state.solverSide}
        correct={state.correct}
        companion={state.companion}
        companionResolving={state.companionResolving}
        speaker={state.speaker}
        elapsedMs={state.elapsedMs}
        spectator={state.spectator}
        allowanceLabel={state.allowanceLabel}
        ratingChange={state.ratingChange}
        legend={state.legend}
        board={state.board}
        line={state.line}
        status={state.status}
        hintStage={state.hintStage}
        ideaShown={state.ideaShown}
        helped={state.helped}
        canGoForward={state.canGoForward}
        onHint={state.onHint}
        onSolution={state.onSolution}
        onRetry={state.onRetry}
        onSkip={state.onSkip}
        onNext={state.onNext}
        nextLabel={state.nextLabel}
        themeLabel={state.themeLabel}
        result={state.result}
        share={state.share}
        probe={state.probe}
        overlay={state.overlay}
      />
    ),
    width
  );
}

export function mountSetup(
  overrides: Partial<PuzzleFeedSetupViewProps> = {}
): void {
  const state = mergeProps(SETUP, overrides);
  mount(
    () => (
      <PuzzleFeedSetupView
        stage={state.stage}
        dailyOnHold={state.dailyOnHold}
        feed={state.feed}
        allowanceLabel={state.allowanceLabel}
        onStart={state.onStart}
        onIncludeAllPuzzles={state.onIncludeAllPuzzles}
        notices={state.notices}
        probe={state.probe}
      />
    ),
    390
  );
}

export function shownIds(): readonly string[] {
  return [...document.querySelectorAll('[data-testid]')]
    .map((node) => node.getAttribute('data-testid') ?? '')
    .sort();
}

export function filledCommands(): readonly string[] {
  return [
    ...document.querySelectorAll(
      '[data-component="Button"][data-variant="solid"]'
    ),
  ].map((button) => button.textContent ?? '');
}

export function region(name: string): Element {
  const found = document.querySelector(`[data-component="${name}"]`);
  if (found === null) throw new Error(`No ${name}`);
  return found;
}
