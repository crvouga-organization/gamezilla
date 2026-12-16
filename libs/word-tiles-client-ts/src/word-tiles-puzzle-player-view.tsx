import type { PuzzlePlayerProps } from '@libs/game-puzzle-client-ts/puzzle-content-client';
import { formatAction } from '@libs/word-tiles-shared-ts/word-tiles-action';
import { parseCell } from '@libs/word-tiles-shared-ts/word-tiles-board';
import {
  encodePosition,
  newPosition,
  type WordTilesPosition,
} from '@libs/word-tiles-shared-ts/word-tiles-position';
import {
  placementOf,
  puzzleProgress,
  rackTileIds,
  readPuzzle,
  type WordTilesPuzzle,
  withinInventory,
} from '@libs/word-tiles-shared-ts/word-tiles-puzzle';
import { replayRelay } from '@libs/word-tiles-shared-ts/word-tiles-relay';
import { t } from '@lingui/core/macro';
import { BlankChoice, WordPlay } from '@pkgs/game-board-ui-client-ts/letters';
import { useGameCuePort } from '@pkgs/turn-game-client-ts/game-cue-port';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { useRandom } from '@pkgs/uuid-client-ts/solid';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
  Show,
} from 'solid-js';
import type { LexiconState } from './use-word-tiles-lexicon';
import {
  assignBlank,
  type Candidate,
  candidateProposal,
  newCandidate,
  pressCell,
  recallAll,
  shuffleRack,
} from './word-tiles-candidate';
import { createDraftCells, rackTiles } from './word-tiles-cells';
import {
  notifyDraftPlacementChange,
  useWordRejectedCue,
} from './word-tiles-draft';
import { bonusLabels, lastMove, tilePoints } from './word-tiles-preferences';
import { previewCandidate } from './word-tiles-preview';
import { PuzzleBonusContext } from './word-tiles-puzzle-bonus-context';
import {
  PuzzlePlacementFeedback,
  UnreadablePuzzle,
} from './word-tiles-puzzle-feedback';
import { WordTilesPuzzleStatus } from './word-tiles-puzzle-status';
import { RelayStatus } from './word-tiles-relay-status';
import { letterRules } from './word-tiles-turn';
import { type BoardCursor, draftLiveScore } from './word-tiles-typing';

export function framePosition(puzzle: WordTilesPuzzle): WordTilesPosition {
  return { ...newPosition(2, puzzle.lexicon), board: puzzle.board };
}

export function puzzleAction(
  proposal: string,
  ids: readonly number[]
): string | null {
  if (!proposal.startsWith('play:')) return null;
  const entries = proposal
    .slice(5)
    .split('.')
    .map((entry) => {
      const match = /^([a-o]\d{1,2})=(\d+)([A-Z]?)$/.exec(entry);
      const index = match === null ? -1 : ids.indexOf(Number(match[2]));
      return match === null || index < 0
        ? null
        : `${match[1]}=${index}${match[3] ?? ''}`;
    });
  return entries.some((e) => e === null) ? null : `play:${entries.join('.')}`;
}

type PuzzleBoardProps = {
  puzzle: WordTilesPuzzle;
  disabled: boolean;
  state: string;
  lexicon: LexiconState;
  onAction: (action: string) => void;
  onRetryLexicon: () => void;
  onReturnToLibrary: () => void;
};

function createPuzzleFrame(props: PuzzleBoardProps) {
  const relay = createMemo(() => {
    if (!props.puzzle.nextRacks || props.lexicon.status !== 'ready')
      return null;
    const result = replayRelay(props.puzzle, props.state);
    return result.valid ? result.value : null;
  });
  const current = createMemo(() => {
    const run = relay();
    return run
      ? {
          ...props.puzzle,
          board: run.board,
          rack: run.racks[run.moves.length] ?? '',
        }
      : props.puzzle;
  });
  return { relay, current };
}

function usePuzzleBoardCues(
  candidate: Accessor<Candidate>,
  preview: Accessor<ReturnType<typeof previewCandidate> | null>
) {
  const cues = useGameCuePort();
  useWordRejectedCue(candidate, preview, cues);
  createEffect(candidate, (next, previous) => {
    if (previous !== undefined)
      notifyDraftPlacementChange(previous, next, cues);
  });
  return cues;
}

function solvedPuzzlePosition(
  puzzle: PuzzleBoardProps['puzzle'],
  position: ReturnType<typeof framePosition>,
  played: string
) {
  const board = position.board.split('');
  for (const tile of placementOf(puzzle, played) ?? [])
    board[tile.cell] = tile.blank ? tile.letter.toLowerCase() : tile.letter;
  return { ...position, board: board.join('') };
}

function submitPuzzleCandidate(
  candidate: Candidate,
  ids: readonly number[],
  preview: ReturnType<typeof previewCandidate>,
  ctx: {
    readonly target: number;
    readonly isRelay: boolean;
    readonly cues: ReturnType<typeof useGameCuePort>;
    readonly onAction: PuzzleBoardProps['onAction'];
  }
): void {
  const proposal = candidateProposal(candidate);
  const action = proposal === null ? null : puzzleAction(proposal, ids);
  if (action === null) return;
  if (candidate.placed.length === 7) {
    ctx.cues.play('word-accepted');
    ctx.cues.play('shoot-the-moon');
  } else if (
    !ctx.isRelay &&
    preview.kind === 'score' &&
    preview.total < ctx.target
  )
    ctx.cues.play('refused');
  ctx.onAction(action);
}

function puzzleFlags(
  props: PuzzleBoardProps,
  relay: ReturnType<typeof createPuzzleFrame>['relay']
) {
  const progress = () => puzzleProgress(props.state);
  const target = () => props.puzzle.target;
  const complete = () =>
    props.puzzle.nextRacks
      ? Boolean(relay()?.finished && (relay()?.total ?? 0) >= target())
      : (progress().score ?? 0) >= target();
  const finished = () => relay()?.finished ?? complete();
  const editable = () =>
    !props.disabled &&
    !finished() &&
    (!props.puzzle.nextRacks || relay() !== null);
  return { progress, target, complete, finished, editable };
}

function usePuzzleDraftState(
  props: PuzzleBoardProps,
  current: Accessor<PuzzleBoardProps['puzzle']>
) {
  const ids = createMemo(() => rackTileIds(current().rack));
  const [cursorState, setCursorState] = createSignal<{
    readonly key: string;
    readonly value: BoardCursor;
  } | null>(null);
  const resetKey = () =>
    `${encodePosition(framePosition(current()))}|${props.state}`;
  const cursor = () => {
    const state = cursorState();
    return state !== null && state.key === resetKey() ? state.value : null;
  };
  const setCursor = (next: BoardCursor | null) =>
    setCursorState(next === null ? null : { key: resetKey(), value: next });
  const [candidate, setCandidate] = createSignal<Candidate>(() => {
    void props.state;
    return newCandidate(
      encodePosition(framePosition(current())),
      ids().join(',')
    );
  });
  const preview = createMemo(() =>
    previewCandidate(framePosition(current()), candidate(), props.lexicon)
  );
  const cues = usePuzzleBoardCues(candidate, preview);
  return { ids, cursor, setCursor, candidate, setCandidate, preview, cues };
}

function createPuzzleBoard(props: PuzzleBoardProps) {
  const random = useRandom();
  const recent = lastMove.use();
  const { relay, current } = createPuzzleFrame(props);
  const draft = usePuzzleDraftState(props, current);
  const flags = puzzleFlags(props, relay);
  const liveScore = createMemo(() =>
    draftLiveScore(draft.candidate(), draft.preview())
  );
  const tiles = createMemo(() =>
    rackTiles(draft.candidate(), flags.editable())
  );
  const cells = createDraftCells(
    () => {
      const pos = framePosition(current());
      return props.puzzle.nextRacks || !flags.complete()
        ? pos
        : solvedPuzzlePosition(
            props.puzzle,
            pos,
            flags.progress().played ?? ''
          );
    },
    draft.candidate,
    flags.editable,
    {
      lastAction: () => {
        const last = relay()?.moves.at(-1);
        return last && recent()
          ? formatAction({ kind: 'place', placed: last.placed, end: null })
          : null;
      },
      cursor: draft.cursor,
    }
  );
  return {
    relay,
    ...flags,
    ...draft,
    liveScore,
    cells,
    tiles,
    submit: () =>
      submitPuzzleCandidate(draft.candidate(), draft.ids(), draft.preview(), {
        target: flags.target(),
        isRelay: Boolean(props.puzzle.nextRacks),
        cues: draft.cues,
        onAction: props.onAction,
      }),
    recall: () => {
      draft.setCursor(null);
      draft.setCandidate(recallAll);
    },
    shuffle: () => {
      draft.cues.play('card-deal', { playbackRate: 1.15 });
      draft.setCandidate((c) => shuffleRack(c, random));
    },
  };
}

function PuzzleBlank(props: {
  state: Pick<
    ReturnType<typeof createPuzzleBoard>,
    'candidate' | 'setCandidate' | 'cells' | 'target' | 'editable'
  >;
}): JSX.Element {
  const bonuses = bonusLabels.use();
  return (
    <Show
      when={props.state.editable() && props.state.candidate().blankAt !== null}
    >
      <BlankChoice
        bonuses={bonuses()}
        testId="word-tiles-puzzle"
        cells={props.state.cells()}
        index={props.state.candidate().blankAt ?? 0}
        summary={t`Target: ${props.state.target()} points`}
        onCancel={() =>
          props.state.setCandidate((c) =>
            c.blankAt === null ? c : pressCell(c, c.blankAt)
          )
        }
        onChoose={(letter) =>
          props.state.setCandidate((c) => assignBlank(c, letter))
        }
      />
    </Show>
  );
}

type PuzzleBoardState = ReturnType<typeof createPuzzleBoard>;

function PuzzleActions(props: {
  state: PuzzleBoardState;
  lexicon: LexiconState;
}): JSX.Element {
  const canPlay = () =>
    props.state.editable() &&
    props.lexicon.status === 'ready' &&
    props.state.preview().playable;
  return (
    <Section purpose="heading">
      <Section purpose="workspace">
        <Action
          scope="step"
          label={t`Play word`}
          disabled={!canPlay()}
          dataSet={{ testid: 'word-tiles-puzzle-submit' }}
          run={props.state.submit}
        />
      </Section>
      <Section purpose="alternativeActions" name={t`Rack tools`}>
        <Action
          purpose="alternative"
          task="cancel"
          label={t`Recall tiles`}
          disabled={
            !props.state.editable() ||
            props.state.candidate().placed.length === 0
          }
          dataSet={{ testid: 'word-tiles-puzzle-recall', action: 'recall' }}
          run={props.state.recall}
        />
        <Action
          purpose="alternative"
          task="shuffle"
          label={t`Shuffle rack`}
          disabled={!props.state.editable()}
          dataSet={{ testid: 'word-tiles-puzzle-shuffle', action: 'shuffle' }}
          run={props.state.shuffle}
        />
      </Section>
    </Section>
  );
}

function PuzzleFeedback(props: {
  state: PuzzleBoardState;
  lexicon: LexiconState;
}): JSX.Element {
  const ready = () =>
    !props.state.complete() &&
    props.state.editable() &&
    props.state.candidate().blankAt === null &&
    props.lexicon.status === 'ready';
  return (
    <Section purpose="unit">
      <Show when={ready()}>
        <PuzzlePlacementFeedback
          preview={props.state.preview()}
          target={props.state.target()}
          relay={props.state.relay()}
          hasPlacement={props.state.candidate().placed.length > 0}
        />
      </Show>
      <PuzzleBonusContext
        cell={props.state
          .cells()
          .find(
            (cell) =>
              parseCell(cell.id) === props.state.candidate().placed.at(-1)?.cell
          )}
      />
    </Section>
  );
}

function TurnProgress(data: {
  puzzle: PuzzleBoardProps;
  state: PuzzleBoardState;
}) {
  return (
    <Show
      when={data.puzzle.puzzle.nextRacks}
      fallback={
        <WordTilesPuzzleStatus
          target={data.state.target()}
          score={data.state.progress().score}
          complete={data.state.complete()}
          disabled={data.puzzle.disabled}
          lexicon={data.puzzle.lexicon}
          onReturnToLibrary={data.puzzle.onReturnToLibrary}
          onRetryLexicon={data.puzzle.onRetryLexicon}
        />
      }
    >
      <RelayStatus
        run={data.state.relay()}
        target={data.state.target()}
        disabled={data.puzzle.disabled}
        lexicon={data.puzzle.lexicon}
        onRetryLexicon={data.puzzle.onRetryLexicon}
        onReturnToLibrary={data.puzzle.onReturnToLibrary}
        onUndo={() => data.puzzle.onAction('rewind')}
      />
    </Show>
  );
}
function createPuzzleRules(
  state: PuzzleBoardState,
  lexicon: () => LexiconState
) {
  const canSubmit = () =>
    state.editable() &&
    lexicon().status === 'ready' &&
    state.preview().playable &&
    state.candidate().selected === null &&
    state.candidate().placed.length > 0;
  return createMemo(() =>
    letterRules(
      state.candidate,
      state.editable,
      (change) => {
        if (state.editable()) state.setCandidate(change);
      },
      {
        cursor: state.cursor,
        setCursor: state.setCursor,
        submit: () => {
          if (!canSubmit()) return false;
          state.submit();
          return true;
        },
      }
    )
  );
}

function PuzzleBoard(props: PuzzleBoardProps): JSX.Element {
  const state = createPuzzleBoard(props);
  const points = tilePoints.use();
  const bonuses = bonusLabels.use();
  const rules = createPuzzleRules(state, () => props.lexicon);
  const { candidate, setCandidate, target, complete, editable, cells } = state;
  return (
    <WordPlay
      task="puzzle"
      cells={cells()}
      points={points()}
      bonuses={bonuses()}
      liveScore={state.liveScore()}
      finished={state.finished()}
      testId="word-tiles-puzzle"
      turn={{
        get letters() {
          return state.tiles();
        },
        get rules() {
          return rules();
        },
        controls: {
          get commands() {
            return <PuzzleActions state={state} lexicon={props.lexicon} />;
          },
          get response() {
            return <PuzzleFeedback state={state} lexicon={props.lexicon} />;
          },
        },
      }}
      progress={<TurnProgress puzzle={props} state={state} />}
      blank={
        <Show when={!complete()}>
          <PuzzleBlank
            state={{ candidate, setCandidate, cells, target, editable }}
          />
        </Show>
      }
    />
  );
}

export type WordTilesPuzzlePlayerViewProps = PuzzlePlayerProps & {
  /** The word list the puzzle pins: loading, ready, or unavailable. */
  readonly lexicon: LexiconState;
  readonly onRetryLexicon: () => void;
  /** Open the existing puzzle library without changing the attempt. */
  readonly onReturnToLibrary: () => void;
};

/**
 * A Word Tiles challenge showing the target, the last
 * move's score, the frozen board and the rack, the move's preview against
 * the word list, and play or recall. `WordTilesPuzzlePlayer` loads the word
 * list the puzzle pins.
 */
export function WordTilesPuzzlePlayerView(
  props: WordTilesPuzzlePlayerViewProps
): JSX.Element {
  const puzzle = createMemo(() => readPuzzle(props.definition));
  return (
    <Show
      when={(() => {
        const read = puzzle();
        return read.valid && withinInventory(read.value) ? read.value : null;
      })()}
      fallback={
        <UnreadablePuzzle onReturnToLibrary={props.onReturnToLibrary} />
      }
    >
      {(read) => (
        <PuzzleBoard
          puzzle={read()}
          disabled={props.disabled}
          state={props.state}
          lexicon={props.lexicon}
          onReturnToLibrary={props.onReturnToLibrary}
          onAction={props.onAction}
          onRetryLexicon={props.onRetryLexicon}
        />
      )}
    </Show>
  );
}
