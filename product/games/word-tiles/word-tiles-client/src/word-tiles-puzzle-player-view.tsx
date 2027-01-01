import { t } from '@lingui/core/macro';
import {
  createSteadyEffect,
  createSteadySignal,
} from '@platform/clock-client/steady';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import {
  BlankChoice,
  WordPlay,
  WordProspect,
} from '@product/game-board-ui-client/letters';
import type { PuzzlePackPlayerProps } from '@product/game-puzzle-client/puzzle-packs-client';
import { useGameCuePort } from '@product/turn-game-client/game-cue-port';
import { formatAction } from '@product/word-tiles-shared/word-tiles-action';
import {
  encodePosition,
  newPosition,
  type WordTilesPosition,
} from '@product/word-tiles-shared/word-tiles-position';
import {
  placementOf,
  puzzleProgress,
  rackTileIds,
  readPuzzle,
  type WordTilesPuzzle,
  withinInventory,
} from '@product/word-tiles-shared/word-tiles-puzzle';
import { replayRelay } from '@product/word-tiles-shared/word-tiles-relay';
import type { ScoringPlay } from '@product/word-tiles-shared/word-tiles-review';
import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo, Show } from 'solid-js';
import type { LexiconState } from './use-word-tiles-lexicon';
import {
  assignBlank,
  type Candidate,
  candidateProposal,
  newCandidate,
  pressCell,
  recallAll,
} from './word-tiles-candidate';
import { createDraftCells, rackTiles } from './word-tiles-cells';
import {
  notifyDraftPlacementChange,
  useWordRejectedCue,
} from './word-tiles-draft';
import { PracticeFeedback, PracticeProgress } from './word-tiles-practice';
import { bonusLabels, lastMove, tilePoints } from './word-tiles-preferences';
import { previewCandidate } from './word-tiles-preview';
import { PuzzleBonusContext } from './word-tiles-puzzle-bonus-context';
import {
  PuzzlePlacementFeedback,
  UnreadablePuzzle,
} from './word-tiles-puzzle-feedback';
import {
  PuzzleLexiconNotice,
  WordTilesPuzzleStatus,
} from './word-tiles-puzzle-status';
import { RelayStatus, UnreadableRelay } from './word-tiles-relay-status';
import { letterRules } from './word-tiles-turn';

export function framePosition(puzzle: WordTilesPuzzle): WordTilesPosition {
  return {
    ...newPosition(2, puzzle.lexicon, puzzle.ruleset),
    board: puzzle.board,
  };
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
      const match = /^([a-u]\d{1,2})=(\d+)([A-Z]?)$/.exec(entry);
      const index = match === null ? -1 : ids.indexOf(Number(match[2]));
      return match === null || index < 0
        ? null
        : `${match[1]}=${index}${match[3] ?? ''}`;
    });
  return entries.some((e) => e === null) ? null : `play:${entries.join('.')}`;
}

type PuzzleBoardProps = {
  puzzle: WordTilesPuzzle;
  drill?: true | undefined;
  disabled: boolean;
  state: string;
  lexicon: LexiconState;
  context?: PuzzlePackPlayerProps['context'];
  onRetryLexicon: () => void;
  onReturnToLibrary: () => void;
} & (
  | { practice?: never; onAction: (action: string) => void }
  | { practice: { play: ScoringPlay; testId: string }; onAction?: never }
);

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
  createSteadyEffect(candidate, (next, previous) => {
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
  cues: ReturnType<typeof usePuzzleBoardCues>,
  onAction: PuzzleBoardProps['onAction']
): void {
  const proposal = candidateProposal(candidate);
  const action = proposal === null ? null : puzzleAction(proposal, ids);
  if (action === null || !onAction) return;
  if (candidate.placed.length === 7) cues.play('combo');
  onAction(action);
}

function createPuzzleBoard(props: PuzzleBoardProps) {
  const recent = lastMove.use();
  const { relay, position, ids, candidate, setCandidate } =
    createPuzzleDraft(props);
  const preview = createMemo(() =>
    previewCandidate(position(), candidate(), props.lexicon)
  );
  const cues = usePuzzleBoardCues(candidate, preview);
  const progress = createMemo(() => puzzleProgress(props.state));
  const target = () => props.puzzle.target;
  const complete = () =>
    !props.practice &&
    (props.puzzle.nextRacks
      ? Boolean(relay()?.finished && (relay()?.total ?? 0) >= target())
      : (progress().score ?? 0) >= target());
  const finished = () => relay()?.finished ?? complete();
  const editable = () =>
    !props.disabled &&
    !finished() &&
    (!props.puzzle.nextRacks || relay() !== null);
  const shownPosition = createMemo(() =>
    props.puzzle.nextRacks || !complete()
      ? position()
      : solvedPuzzlePosition(props.puzzle, position(), progress().played ?? '')
  );
  const cells = createDraftCells(shownPosition, candidate, editable, () => {
    const last = relay()?.moves.at(-1);
    if (!last || !recent()) return null;
    const { placed } = last;
    return formatAction(
      { kind: 'place', placed, end: null },
      props.puzzle.ruleset
    );
  });
  const tiles = createMemo(() => rackTiles(candidate(), editable()));
  const submit = () =>
    submitPuzzleCandidate(candidate(), ids(), cues, props.onAction);
  const clear = () => {
    if (editable()) setCandidate(recallAll);
  };
  return {
    relay,
    finished,
    submit,
    clear,
    candidate,
    setCandidate,
    preview,
    progress,
    target,
    complete,
    editable,
    cells,
    tiles,
  };
}

function PuzzleBlank(props: {
  testId: string;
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
        testId={props.testId}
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
  return (
    <Section purpose="heading">
      <Section purpose="workspace">
        <Action
          purpose="primary"
          scope="step"
          label={t`Play word`}
          disabled={
            !props.state.editable() ||
            props.lexicon.status !== 'ready' ||
            !props.state.preview().playable
          }
          dataSet={{ testid: 'word-tiles-puzzle-submit' }}
          run={props.state.submit}
        />
      </Section>
      <Action
        purpose="alternative"
        scope="lobby"
        label={t`Recall`}
        disabled={
          !props.state.editable() || props.state.candidate().placed.length === 0
        }
        dataSet={{ testid: 'word-tiles-puzzle-recall' }}
        run={props.state.clear}
      />
    </Section>
  );
}

function PuzzleFeedback(props: {
  state: PuzzleBoardState;
  lexicon: LexiconState;
}): JSX.Element {
  const active = () =>
    !props.state.complete() &&
    props.state.editable() &&
    props.state.candidate().blankAt === null;
  const ready = () => active() && props.lexicon.status === 'ready';
  return (
    <Section purpose="unit">
      <Show
        when={ready()}
        fallback={
          <Show when={active() && props.lexicon.status === 'loading'}>
            <Section purpose="unit">
              <Narrative purpose="objective">{'\u00a0'}</Narrative>
              <WordProspect state="waiting" />
            </Section>
          </Show>
        }
      >
        <PuzzlePlacementFeedback
          preview={props.state.preview()}
          target={props.state.target()}
          relay={props.state.relay()}
          hasPlacement={props.state.candidate().placed.length > 0}
        />
      </Show>
      <PuzzleBonusContext
        cell={
          props.state.cells()[props.state.candidate().placed.at(-1)?.cell ?? -1]
        }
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
          shellOffersWayOn={data.puzzle.context?.shellOffersWayOn}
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
        shellOffersWayOn={data.puzzle.context?.shellOffersWayOn}
        onRetryLexicon={data.puzzle.onRetryLexicon}
        onReturnToLibrary={data.puzzle.onReturnToLibrary}
        onUndo={() => data.puzzle.onAction?.('rewind')}
      />
    </Show>
  );
}
function puzzleControls(props: PuzzleBoardProps, state: PuzzleBoardState) {
  return {
    get commands() {
      return (
        <Show
          when={props.practice}
          fallback={<PuzzleActions state={state} lexicon={props.lexicon} />}
        >
          <Action
            purpose="alternative"
            label={t`Recall tiles`}
            disabled={!state.candidate().placed.length}
            run={state.clear}
          />
        </Show>
      );
    },
    get response() {
      return (
        <Show
          when={props.practice}
          fallback={<PuzzleFeedback state={state} lexicon={props.lexicon} />}
        >
          {(practice) => (
            <Show
              when={props.lexicon.status === 'ready'}
              fallback={
                <PuzzleLexiconNotice
                  hidden={false}
                  lexicon={props.lexicon}
                  onRetryLexicon={props.onRetryLexicon}
                />
              }
            >
              <PracticeFeedback
                play={practice().play}
                preview={state.preview()}
              />
            </Show>
          )}
        </Show>
      );
    },
  };
}

export function PuzzleBoard(props: PuzzleBoardProps): JSX.Element {
  const state = createPuzzleBoard(props);
  const unreadable = () =>
    props.puzzle.nextRacks !== undefined &&
    props.lexicon.status === 'ready' &&
    state.relay() === null;
  return (
    <Show
      when={!unreadable()}
      fallback={
        <UnreadableRelay
          context={props.context}
          onReturnToLibrary={props.onReturnToLibrary}
        />
      }
    >
      {puzzleWorkbench(props, state)}
    </Show>
  );
}

function puzzleWorkbench(
  props: PuzzleBoardProps,
  state: PuzzleBoardState
): JSX.Element {
  const testId = () => props.practice?.testId ?? 'word-tiles-puzzle';
  const points = tilePoints.use();
  const bonuses = bonusLabels.use();
  const rules = createMemo(() =>
    letterRules(state.candidate, state.editable, (change) => {
      if (state.editable()) state.setCandidate(change);
    })
  );
  const { candidate, setCandidate, target, complete } = state;
  const { editable, cells } = state;
  return (
    <WordPlay
      task="puzzle"
      practice={props.practice !== undefined || props.drill === true}
      cells={cells()}
      points={points()}
      bonuses={bonuses()}
      finished={state.finished()}
      testId={testId()}
      turn={{
        get letters() {
          return state.tiles();
        },
        get rules() {
          return rules();
        },
        controls: puzzleControls(props, state),
      }}
      progress={
        props.practice ? (
          <PracticeProgress
            play={props.practice.play}
            back={props.onReturnToLibrary}
          />
        ) : (
          <TurnProgress puzzle={props} state={state} />
        )
      }
      blank={
        <Show when={!complete()}>
          <PuzzleBlank
            testId={testId()}
            state={{ candidate, setCandidate, cells, target, editable }}
          />
        </Show>
      }
    />
  );
}

export type WordTilesPuzzlePlayerViewProps = PuzzlePackPlayerProps & {
  readonly drill?: true | undefined;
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
          drill={props.drill}
          disabled={props.disabled}
          state={props.state}
          lexicon={props.lexicon}
          context={props.context}
          onReturnToLibrary={props.onReturnToLibrary}
          onAction={props.onAction}
          onRetryLexicon={props.onRetryLexicon}
        />
      )}
    </Show>
  );
}

function createPuzzleDraft(props: PuzzleBoardProps) {
  const { relay, current } = createPuzzleFrame(props);
  const ids = createMemo(() => rackTileIds(current().rack));
  const position = createMemo(() => framePosition(current()));
  const [candidate, setCandidate] = createSteadySignal(
    () => ({
      state: props.state,
      position: encodePosition(position()),
      rack: ids().join(','),
    }),
    ({ position, rack }): Candidate => newCandidate(position, rack)
  );
  return { relay, position, ids, candidate, setCandidate };
}
