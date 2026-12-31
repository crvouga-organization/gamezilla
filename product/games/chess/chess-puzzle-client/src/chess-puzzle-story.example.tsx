import { KvProvider } from '@platform/kv-client/solid';
import {
  AudioPlaybackProvider,
  SoundsPreferenceProvider,
} from '@platform/sounds-client/contexts';
import { createInMemoryAudioPlaybackPort } from '@platform/sounds-shared/in-memory-audio-playback-port';
import {
  PUZZLE_PLAY_STORY_ARGS,
  PuzzleFeedStageScreenView,
  STORY_LINE,
  type StoryPuzzleBoardProps,
  storyLine,
} from '@product/game-puzzle-client/puzzle-screen-story.example';
import type { JSX } from '@solidjs/web';
import { createSignal } from 'solid-js';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { createJSXDecorator } from 'storybook-solidjs-vite';
import { ChessPuzzleBoard } from './chess-puzzle-board';
import {
  type ChessSaved,
  chessSavedKv,
} from './chess-saved-preferences.example';
import { puzzleAncestors, puzzleRectangle } from './puzzle-rectangle.example';

export const withChessPuzzleBoardContext = createJSXDecorator((Story) => (
  <AudioPlaybackProvider value={createInMemoryAudioPlaybackPort()}>
    <SoundsPreferenceProvider>
      <Story />
    </SoundsPreferenceProvider>
  </AudioPlaybackProvider>
));

export function withChessPreferences(saved: ChessSaved) {
  return createJSXDecorator((Story) => (
    <KvProvider value={chessSavedKv(saved)}>
      <Story />
    </KvProvider>
  ));
}

const noop = (): void => {};

export function StoryChessPuzzleBoard(
  props: StoryPuzzleBoardProps
): JSX.Element {
  return (
    <ChessPuzzleBoard
      mode="play"
      position={props.position}
      orientation="white"
      interactive
      sound={false}
      syncKey={0}
      onAction={noop}
      testId={props.testId}
      setup={null}
      hand={null}
      committed={[]}
      commitment={null}
      progression="jump"
      marks={props.marks ?? { wrong: null, hint: null, solution: null }}
      suggestions={[]}
      lastAction={props.lastAction ?? null}
    />
  );
}

const STEPS = [
  { position: STORY_LINE.start, move: 'f3e5', reply: 'g4d1' },
  { position: STORY_LINE.afterBxd1, move: 'c4f7', reply: 'e8e7' },
  { position: STORY_LINE.afterKe7, move: 'c3d5', reply: 'c3d5' },
] as const;

function pliesAfter(step: number): number {
  return Math.min(6, 1 + step * 2);
}

function createJourney() {
  const [step, setStep] = createSignal(0);
  const [wrong, setWrong] = createSignal(false);
  const [hint, setHint] = createSignal(false);
  const [revision, setRevision] = createSignal(0);
  const solved = () => step() === STEPS.length;
  const position = () =>
    wrong() ? STORY_LINE.wrong : (STEPS[step()]?.position ?? STORY_LINE.mate);
  const lastAction = () =>
    step() > 0 ? (STEPS[step() - 1]?.reply ?? null) : 'g7g6';
  const retry = () => {
    setWrong(false);
    setHint(false);
    setRevision((value) => value + 1);
  };
  const play = (action: string) => {
    if (action === STEPS[step()]?.move) {
      setStep((value) => value + 1);
      setHint(false);
    } else if (step() === 0 && action === 'c3d5') setWrong(true);
  };
  return {
    step,
    wrong,
    hint,
    revision,
    solved,
    position,
    lastAction,
    retry,
    play,
    showHint: () => setHint(true),
  };
}

type Journey = ReturnType<typeof createJourney>;

function journeyCompanion(journey: Journey): string {
  if (journey.wrong()) return 'Nxe5 was better. Another try is unrated.';
  if (journey.solved()) return 'Checkmate. Puzzle solved.';
  return journey.hint()
    ? 'Look at the knight on f3. What can it take?'
    : 'Find the forcing move.';
}

function journeyBoard(journey: Journey) {
  return (
    <ChessPuzzleBoard
      mode="play"
      position={journey.position()}
      orientation="white"
      interactive={!journey.wrong() && !journey.solved()}
      sound={false}
      syncKey={journey.revision()}
      onAction={journey.play}
      testId="chess-puzzle-journey"
      setup={null}
      hand={null}
      committed={[]}
      commitment={null}
      progression="jump"
      marks={{
        wrong: journey.wrong() ? 'd5' : null,
        hint: journey.hint() ? 'f3' : null,
        solution: null,
      }}
      suggestions={[]}
      lastAction={journey.lastAction()}
    />
  );
}

export function ChessPuzzleJourney() {
  const journey = createJourney();
  const { wrong, solved, hint, step } = journey;
  return (
    <PuzzleFeedStageScreenView
      supportsMoveBrowsing={PUZZLE_PLAY_STORY_ARGS.supportsMoveBrowsing}
      solverSide={PUZZLE_PLAY_STORY_ARGS.solverSide}
      correct={PUZZLE_PLAY_STORY_ARGS.correct}
      companionResolving={PUZZLE_PLAY_STORY_ARGS.companionResolving}
      speaker={PUZZLE_PLAY_STORY_ARGS.speaker}
      elapsedMs={PUZZLE_PLAY_STORY_ARGS.elapsedMs}
      spectator={PUZZLE_PLAY_STORY_ARGS.spectator}
      allowanceLabel={PUZZLE_PLAY_STORY_ARGS.allowanceLabel}
      ratingChange={PUZZLE_PLAY_STORY_ARGS.ratingChange}
      legend={PUZZLE_PLAY_STORY_ARGS.legend}
      canGoForward={PUZZLE_PLAY_STORY_ARGS.canGoForward}
      onSolution={PUZZLE_PLAY_STORY_ARGS.onSolution}
      onSkip={PUZZLE_PLAY_STORY_ARGS.onSkip}
      onNext={PUZZLE_PLAY_STORY_ARGS.onNext}
      themeLabel={PUZZLE_PLAY_STORY_ARGS.themeLabel}
      result={PUZZLE_PLAY_STORY_ARGS.result}
      share={PUZZLE_PLAY_STORY_ARGS.share}
      probe={PUZZLE_PLAY_STORY_ARGS.probe}
      overlay={PUZZLE_PLAY_STORY_ARGS.overlay}
      line={storyLine({ count: pliesAfter(step()), awaiting: !solved() })}
      status={wrong() ? 'wrong' : solved() ? 'solved' : 'solving'}
      statusKind={wrong() ? 'failed' : solved() ? 'solved' : 'started'}
      hintStage={hint() ? 'highlight' : 'none'}
      companion={{ message: journeyCompanion(journey) }}
      onHint={journey.showHint}
      onRetry={journey.retry}
      board={() => journeyBoard(journey)}
    />
  );
}

type Boundary = readonly [
  edge: string,
  actual: number,
  limit: number,
  minimum: boolean,
];

const SHORT_VIEWPORT_CELL = 24;

function cellBoundaries(cell: HTMLElement, minimumCell: number): Boundary[] {
  const bounds = cell.getBoundingClientRect();
  const result: Boundary[] = [
    ['width', bounds.width, minimumCell, true],
    ['height', bounds.height, minimumCell, true],
  ];
  for (const parent of puzzleAncestors(cell)) {
    const style = getComputedStyle(parent);
    const clip = parent.getBoundingClientRect();
    if (/hidden|clip|auto|scroll/.test(style.overflowY))
      result.push(
        ['top', bounds.top, clip.top, true],
        ['bottom', bounds.bottom, clip.bottom, false]
      );
    if (/hidden|clip|auto|scroll/.test(style.overflowX))
      result.push(
        ['left', bounds.left, clip.left, true],
        ['right', bounds.right, clip.right, false]
      );
  }
  return result;
}

export async function assertPuzzleBounds(canvasElement: HTMLElement) {
  const cells = canvasElement.querySelectorAll<HTMLElement>(
    'button[data-square]'
  );
  await expect(cells.length).toBe(64);
  const room = await assertPuzzleTouchSize(canvasElement);
  const minimumCell = room < 320 ? SHORT_VIEWPORT_CELL : 32;
  const violations = [];
  for (const cell of cells) {
    for (const [edge, actual, limit, minimum] of cellBoundaries(
      cell,
      minimumCell
    )) {
      if (!(minimum ? actual >= limit : actual <= limit))
        violations.push({
          square: cell.dataset['square'],
          edge,
          actual,
          limit,
          minimum,
        });
    }
  }
  await expect(violations).toEqual([]);
  await expect(
    canvasElement.querySelector('[data-component="ChessBoardFrame"]')
  ).toBeNull();
  await expect(canvasElement.querySelectorAll('text[data-ink]')).toHaveLength(
    16
  );
}

export async function checkPuzzleFirstRank(canvasElement: HTMLElement) {
  await assertPuzzleBounds(canvasElement);
  const canvas = within(canvasElement);
  const king = canvas.getByRole('button', { name: /^e1, White king/ });
  await waitFor(() => expect(king).toHaveAttribute('aria-disabled', 'false'));
  const bounds = king.getBoundingClientRect();
  await userEvent.pointer({
    target: canvas.getByRole('application', { name: /Chess board/ }),
    coords: {
      clientX: bounds.left + bounds.width / 2,
      clientY: bounds.top + bounds.height / 2,
    },
    keys: '[MouseLeft]',
  });
  await expect(king).toHaveAttribute('aria-pressed', 'true');
  await expect(
    canvas.getByRole('button', { name: /^f1, empty, Legal destination/ })
  ).toBeVisible();
  await userEvent.keyboard('{Escape}');
  await expect(king).toHaveAttribute('aria-pressed', 'false');
}

export async function assertStablePuzzleRectangle(
  canvas: HTMLElement,
  before: ReturnType<typeof puzzleRectangle>,
  step: 'solved' | 'wrong-move' | 'retry' | 'keyboard-help'
) {
  const after = puzzleRectangle(canvas);
  for (const edge of ['left', 'top', 'width', 'height'] as const)
    await expect(
      Math.abs(after[edge] - before[edge]),
      `${step} ${edge}: ${JSON.stringify({ before, after })}`
    ).toBeLessThanOrEqual(1);
}

function boardHeightBudget(view: Window | null): number {
  if (!view) return Number.POSITIVE_INFINITY;
  if (view.innerWidth > view.innerHeight)
    return view.innerHeight - (53 + 48 + 3 + 20 + 4 + 2);
  return view.innerHeight - (57 + 88 + 44 + 56 + 4 + 4);
}

async function assertPuzzleTouchSize(canvas: HTMLElement): Promise<number> {
  const board = puzzleRectangle(canvas);
  const chrome = 2 * 16 + 16 + 4 + 2 * 2;
  const view = canvas.ownerDocument.defaultView;
  const minimum = Math.min(
    320,
    canvas.clientWidth - chrome,
    boardHeightBudget(view)
  );
  await expect(board.width).toBeGreaterThanOrEqual(minimum);
  return minimum;
}
