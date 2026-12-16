import {
  decodePosition,
  type WordTilesPosition,
} from '@libs/word-tiles-shared-ts/word-tiles-position';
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
} from 'solid-js';
import type { LexiconState } from './use-word-tiles-lexicon';
import { type Candidate, newCandidate, rebase } from './word-tiles-candidate';
import { previewCandidate, type WordTilesPreview } from './word-tiles-preview';
import type { BoardCursor } from './word-tiles-typing';

export type WordTilesDraft = {
  readonly props: GameBoardProps;
  readonly position: Accessor<WordTilesPosition | null>;
  readonly candidate: Accessor<Candidate>;
  readonly cursor: Accessor<BoardCursor | null>;
  readonly setCursor: (next: BoardCursor | null) => void;
  readonly update: (change: (candidate: Candidate) => Candidate) => void;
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
  else if (next.placed.length === 0 && previous.placed.length > 1)
    cues.play('card-deal');
  else if (next.placed.length < previous.placed.length)
    cues.play('tile-remove');
  else if (
    next.placed.length > 0 &&
    next.blankAt === previous.blankAt &&
    next.placed !== previous.placed
  )
    cues.play('tile-place');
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

export function createWordTilesDraft(
  props: GameBoardProps,
  lexicon: WordTilesDraft['lexicon']
): WordTilesDraft {
  const cues = useGameCuePort();
  const position = createMemo(() => decodePosition(props.position));
  const syncKey = createMemo(() => props.syncKey);
  const [cursorState, setCursorState] = createSignal<{
    readonly key: string;
    readonly value: BoardCursor;
  } | null>(null);
  const resetKey = () => `${props.position}|${syncKey()}`;
  const cursor = () => {
    const state = cursorState();
    return state !== null && state.key === resetKey() ? state.value : null;
  };
  const setCursor = (next: BoardCursor | null) =>
    setCursorState(next === null ? null : { key: resetKey(), value: next });
  const [candidate, setCandidate] = createSignal<Candidate>((previous) => {
    syncKey();
    return previous
      ? rebase(previous, props.position, props.hand)
      : newCandidate(props.position, props.hand);
  });
  const preview = createMemo(() => {
    const decoded = position();
    return decoded === null
      ? null
      : previewCandidate(decoded, candidate(), lexicon.state());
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
        if (next.exchange !== null) setCursor(null);
        notifyDraftPlacementChange(previous, next, cues);
        return next;
      }),
    editable: () => props.hand !== null && position()?.ended === null,
    preview,
    lexicon,
  };
}
