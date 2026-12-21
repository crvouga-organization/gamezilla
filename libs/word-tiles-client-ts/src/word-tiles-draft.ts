import { benchmarkRack } from '@libs/word-tiles-shared-ts/word-tiles-equity';
import { parseHand } from '@libs/word-tiles-shared-ts/word-tiles-hidden';
import {
  decodePosition,
  type WordTilesPosition,
} from '@libs/word-tiles-shared-ts/word-tiles-position';
import { challengeMode } from '@libs/word-tiles-shared-ts/word-tiles-settings';
import {
  afterPaint,
  useOptionalFramePort,
  useOptionalTimers,
} from '@pkgs/clock-client-ts/solid';
import {
  type GameCuePort,
  useGameCuePort,
} from '@pkgs/turn-game-client-ts/game-cue-port';
import type { GameBoardProps } from '@pkgs/turn-game-shared-ts/game-presentation';
import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
  untrack,
} from 'solid-js';
import type { LexiconState } from './use-word-tiles-lexicon';
import { type Candidate, newCandidate, rebase } from './word-tiles-candidate';
import { wordStrength } from './word-tiles-preferences';
import { previewCandidate, type WordTilesPreview } from './word-tiles-preview';
import type { TypingCursor } from './word-tiles-typing';

export type WordTilesDraft = {
  readonly props: GameBoardProps;
  readonly position: Accessor<WordTilesPosition | null>;
  readonly candidate: Accessor<Candidate>;
  readonly cursor: Accessor<TypingCursor | null>;
  readonly setCursor: (cursor: TypingCursor | null) => void;
  readonly update: (change: (candidate: Candidate) => Candidate) => void;
  readonly editable: Accessor<boolean>;
  readonly submitting: Accessor<boolean>;
  readonly submit: (action: string) => void;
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
  createEffect(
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
  return createMemo(() => {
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
    return benchmarkRack({
      board: decoded.board,
      ruleset: decoded.ruleset,
      rack,
      trie: state.lexicon.trie,
      budget: 8_000,
    });
  });
}

function createDeferredSubmit(
  props: GameBoardProps,
  resetKey: Accessor<string>
) {
  const frame = useOptionalFramePort();
  const timers = useOptionalTimers();
  const [submitting, setSubmitting] = createSignal<boolean>(() => {
    resetKey();
    return false;
  });
  let stop = (): void => undefined;
  const cancel = (): void => {
    stop();
    stop = () => undefined;
  };
  onCleanup(cancel);
  createEffect(resetKey, (next, previous) => {
    if (previous !== undefined && next !== previous) cancel();
  });
  const deliver = (action: string): void => {
    props.onAction(action);
  };
  const submit = (action: string): void => {
    if (untrack(submitting)) return;
    if (!frame?.synchronizedWithPaint || timers === undefined) {
      deliver(action);
      return;
    }
    const key = untrack(resetKey);
    setSubmitting(true);
    cancel();
    stop = afterPaint(frame, timers, () => {
      stop = () => undefined;
      if (untrack(resetKey) === key) deliver(action);
    });
  };
  return { submitting, submit };
}

export function createWordTilesDraft(
  props: GameBoardProps,
  lexicon: WordTilesDraft['lexicon']
): WordTilesDraft {
  const cues = useGameCuePort();
  const position = createMemo(() => decodePosition(props.position));
  const syncKey = createMemo(() => props.syncKey);
  const resetKey = createMemo(() => `${props.position}\0${syncKey()}`);
  const [candidate, setCandidate] = createSignal<Candidate>((previous) => {
    syncKey();
    return previous
      ? rebase(previous, props.position, props.hand)
      : newCandidate(props.position, props.hand);
  });
  const { submitting, submit } = createDeferredSubmit(props, resetKey);
  const [cursor, setCursor] = createSignal<TypingCursor | null>(null);
  createEffect(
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
    editable: () =>
      props.hand !== null && position()?.ended === null && !position()?.pending,
    submitting,
    submit,
    preview,
    lexicon,
  };
}
