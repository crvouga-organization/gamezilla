import {
  afterPaint,
  useOptionalFramePort,
  useOptionalTimers,
} from '@platform/clock-client/solid';
import {
  createSteadyEffect,
  createSteadySignal,
} from '@platform/clock-client/steady';
import type { GameBoardProps } from '@platform/turn-game-shared/game-presentation';
import {
  type GameCuePort,
  useGameCuePort,
} from '@product/turn-game-client/game-cue-port';
import { wordTilesActor } from '@product/word-tiles-shared/word-tiles-analysis';
import type { RackBenchmark } from '@product/word-tiles-shared/word-tiles-equity';
import { parseHand } from '@product/word-tiles-shared/word-tiles-hidden';
import {
  decodePosition,
  type WordTilesPosition,
} from '@product/word-tiles-shared/word-tiles-position';
import { challengeMode } from '@product/word-tiles-shared/word-tiles-settings';
import {
  type Accessor,
  createMemo,
  createSignal,
  onCleanup,
  untrack,
} from 'solid-js';
import type { LexiconState } from './use-word-tiles-lexicon';
import {
  type Candidate,
  newCandidate,
  rebase,
  recallAll,
} from './word-tiles-candidate';
import { wordStrength } from './word-tiles-preferences';
import { previewCandidate, type WordTilesPreview } from './word-tiles-preview';
import type { TypingCursor } from './word-tiles-typing';

export type WordTilesDraft = {
  readonly props: GameBoardProps;
  readonly position: Accessor<WordTilesPosition | null>;
  readonly over: Accessor<boolean>;
  readonly candidate: Accessor<Candidate>;
  readonly cursor: Accessor<TypingCursor | null>;
  readonly setCursor: (cursor: TypingCursor | null) => void;
  readonly update: (change: (candidate: Candidate) => Candidate) => void;
  readonly submit: (action: string) => void;
  readonly submitting: Accessor<boolean>;
  readonly editable: Accessor<boolean>;
  readonly preview: Accessor<WordTilesPreview | null>;
  readonly lexicon: {
    readonly state: Accessor<LexiconState>;
    readonly retry: () => void;
  };
};

export function notifyDraftPlacementChange(
  previous: Candidate,
  next: Candidate,
  cues: GameCuePort
): void {
  if (next.placed.length > previous.placed.length) cues.play('tile-place');
  else if (next.placed.length < previous.placed.length)
    cues.play('tile-remove');
}

export function useWordRejectedCue(
  candidate: Accessor<Candidate>,
  preview: Accessor<WordTilesPreview | null>,
  cues: GameCuePort
): void {
  createSteadyEffect(
    () => {
      const current = preview();
      return (
        candidate().placed.length > 0 &&
        current?.kind === 'score' &&
        current.checked &&
        !current.playable
      );
    },
    (rejected, before) => {
      if (before === false && rejected) cues.play('word-rejected');
    }
  );
}

function createBenchmark(
  props: GameBoardProps,
  position: WordTilesDraft['position'],
  lexicon: WordTilesDraft['lexicon']
) {
  const showStrength = wordStrength.use();
  const request = createMemo(() => {
    if (!showStrength()) return null;
    const decoded = position();
    const state = lexicon.state();
    const rack = parseHand(props.hand ?? '');
    if (
      decoded?.ended !== null ||
      challengeMode(decoded.ruleset) !== 'strict' ||
      state.status !== 'ready' ||
      rack === null ||
      rack.length === 0
    )
      return null;
    return { position: props.position, hand: rack.join(',') };
  });
  const [benchmark, setBenchmark] = createSignal<RackBenchmark | null>(null);
  let active: AbortController | undefined;
  onCleanup(() => active?.abort());
  createSteadyEffect(request, (input) => {
    active?.abort();
    setBenchmark(null);
    if (!input) return;
    const controller = new AbortController();
    active = controller;
    void wordTilesActor()
      .ask({ kind: 'benchmark', ...input }, { signal: controller.signal })
      .then(
        (result) => {
          if (!controller.signal.aborted && result.kind === 'benchmark')
            setBenchmark(result.benchmark);
        },
        () => {
          if (!controller.signal.aborted) setBenchmark(null);
        }
      );
  });
  return benchmark;
}

function useDeferredSubmit(source: GameBoardProps) {
  const frame = useOptionalFramePort();
  const timers = useOptionalTimers();
  const turn = () => [source.position, source.syncKey, source.interactive];
  const [submitting, setSubmitting] = createSteadySignal(turn, () => false);
  let generation = 0;
  let stopSubmit = (): void => undefined;
  const cancelSubmit = (): void => {
    generation += 1;
    stopSubmit();
    stopSubmit = () => undefined;
  };
  onCleanup(cancelSubmit);
  createSteadyEffect(turn, cancelSubmit);
  const deliver = (action: string): void => {
    source.onAction(action);
  };
  const submit = (action: string): void => {
    if (untrack(submitting)) return;
    if (!frame?.synchronizedWithPaint || timers === undefined) {
      deliver(action);
      return;
    }
    setSubmitting(true);
    cancelSubmit();
    const expected = generation;
    stopSubmit = afterPaint(frame, timers, () => {
      stopSubmit = () => undefined;
      if (generation === expected) deliver(action);
    });
  };
  return { submit, submitting };
}

function createCandidate(props: GameBoardProps, over: Accessor<boolean>) {
  return createSteadySignal(
    () => ({
      position: props.position,
      hand: props.hand,
      syncKey: props.syncKey,
      over: over(),
    }),
    (now, previous: Candidate | undefined): Candidate => {
      const next = previous
        ? rebase(previous, now.position, now.hand)
        : newCandidate(now.position, now.hand);
      return now.over ? recallAll(next) : next;
    }
  );
}

export function createWordTilesDraft(
  props: GameBoardProps,
  lexicon: WordTilesDraft['lexicon']
): WordTilesDraft {
  const cues = useGameCuePort();
  const encoded = createMemo(() => props.position);
  const position = createMemo(() => decodePosition(encoded()));
  const over = createMemo(
    () =>
      props.finalPosition !== undefined || (position()?.ended ?? null) !== null
  );
  const [candidate, setCandidate] = createCandidate(props, over);
  const { submit, submitting } = useDeferredSubmit(props);
  const [cursor, setCursor] = createSignal<TypingCursor | null>(null);
  createSteadyEffect(
    () => props.position,
    () => {
      setCursor(null);
    }
  );
  const benchmark = createBenchmark(props, position, lexicon);
  const preview = createMemo(() => {
    const decoded = position();
    return decoded === null
      ? null
      : previewCandidate(decoded, candidate(), lexicon.state(), benchmark());
  });
  useWordRejectedCue(candidate, preview, cues);
  return {
    props,
    position,
    over,
    candidate,
    cursor,
    setCursor,
    update: (change) =>
      setCandidate((previous) => {
        const next = change(previous);
        if (next.exchange !== null || next.blankAt !== null) setCursor(null);
        notifyDraftPlacementChange(previous, next, cues);
        return next;
      }),
    submit,
    submitting,
    editable: () =>
      props.hand !== null &&
      position() !== null &&
      !over() &&
      !position()?.pending,
    preview,
    lexicon,
  };
}
