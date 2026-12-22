import {
  PUZZLE_PLAY_STORY_ARGS,
  PuzzleStageScreenView,
  STORY_LINE,
  type StoryPuzzleBoardProps,
  storyLine,
} from '@libs/game-puzzle-client-ts/puzzle-screen-story.example';
import { KvProvider } from '@pkgs/kv-root-client-ts/solid';
import {
  AudioPlaybackProvider,
  SoundsPreferenceProvider,
} from '@pkgs/sounds-client-ts/solid';
import { createInMemoryAudioPlaybackPort } from '@pkgs/sounds-shared-ts/in-memory-audio-playback-port';
import type { JSX } from '@solidjs/web';
import { createSignal } from 'solid-js';
import { createJSXDecorator } from 'storybook-solidjs-vite';
import { ChessPuzzleBoard } from './chess-puzzle-board';
import {
  type ChessSaved,
  chessSavedKv,
} from './chess-saved-preferences.example';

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
  if (journey.wrong())
    return 'That knight move misses the tactic. Retry from the same position.';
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
    <PuzzleStageScreenView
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
