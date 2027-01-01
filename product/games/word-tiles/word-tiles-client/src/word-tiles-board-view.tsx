import { t } from '@lingui/core/macro';
import type { GameFrameBoardSession } from '@platform/turn-game-shared/game-frame';
import type { GameBoardProps } from '@platform/turn-game-shared/game-presentation';
import {
  Action,
  useContinuation,
} from '@platform/ui-semantic-client/semantic-action';
import {
  Destination,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { useSpaceSessionStatus } from '@platform/ui-semantic-client/semantic-session';
import { Alert } from '@platform/ui-semantic-client/semantic-state';
import {
  BlankChoice,
  type LetterCell,
  MoveChoices,
  TileBagDrawer,
  WordPlay,
} from '@product/game-board-ui-client/letters';
import type { WordTilesPosition } from '@product/word-tiles-shared/word-tiles-position';
import {
  extractBoardWords,
  unseenTiles,
} from '@product/word-tiles-shared/word-tiles-tracker';
import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo, createSignal, Show } from 'solid-js';
import type { LexiconState } from './use-word-tiles-lexicon';
import { wordTilesActions } from './word-tiles-actions';
import { assignBlank, pressCell } from './word-tiles-candidate';
import { createDraftCells, rackTiles } from './word-tiles-cells';
import { challengeOffer } from './word-tiles-challenge';
import { useMoveConfirmation } from './word-tiles-confirmation';
import { createWordTilesDraft, type WordTilesDraft } from './word-tiles-draft';
import { suggestedPlacement, WordTilesDrill } from './word-tiles-drill';
import { completedReplay, FinalScoring } from './word-tiles-final-scoring';
import { playerName, WordTilesPreviewPanel } from './word-tiles-panels';
import { bonusLabels, lastMove, tilePoints } from './word-tiles-preferences';
import type { WordTilesPreview } from './word-tiles-preview';
import { letterRules } from './word-tiles-turn';
import { playedWords } from './word-tiles-word-history';

function seatCommands(props: {
  draft: WordTilesDraft;
  position: WordTilesPosition;
  cells: Accessor<readonly LetterCell[]>;
  commands: () => JSX.Element;
}) {
  return {
    get commands() {
      return <props.commands />;
    },
    get response() {
      return (
        <DraftControls
          draft={props.draft}
          position={props.position}
          cells={props.cells}
        />
      );
    },
  };
}

function seatTurn(
  props: {
    draft: WordTilesDraft;
    position: WordTilesPosition;
    random: () => number;
  },
  cells: () => readonly LetterCell[]
) {
  const device = useSpaceSessionStatus();
  const local = createLocalActions(props);
  const tiles = createMemo(() =>
    rackTiles(props.draft.candidate(), props.draft.editable())
  );
  const rules = createMemo(() =>
    letterRules(
      () => props.draft.candidate(),
      () => props.draft.editable(),
      (change) => props.draft.update(change),
      {
        cursor: props.draft.cursor,
        setCursor: props.draft.setCursor,
        submit: local.submit,
      }
    )
  );
  const controls = () =>
    device?.readOnly
      ? null
      : seatCommands({
          draft: props.draft,
          position: props.position,
          cells,
          commands: local.Commands,
        });
  return createMemo(() =>
    props.draft.props.hand === null
      ? null
      : {
          get letters() {
            return tiles();
          },
          get rules() {
            return rules();
          },
          get controls() {
            return controls();
          },
        }
  );
}

function SeatBoard(props: {
  draft: WordTilesDraft;
  position: WordTilesPosition;
  random: () => number;
}): JSX.Element {
  const suggestion = createMemo(() =>
    props.draft.props.suggested && !props.draft.props.interactive
      ? suggestedPlacement(props.position, props.draft.props.suggested)
      : null
  );
  const [drill, setDrill] =
    createSignal<ReturnType<typeof suggestedPlacement>>(null);
  const launcher = useContinuation({ reveal: true });
  function back() {
    setDrill(null);
    launcher.resume();
  }
  return (
    <Show
      when={drill() && drill() === suggestion() ? drill() : null}
      fallback={
        <>
          <Show when={suggestion()?.bingo}>
            <Section purpose="navigation">
              <Action
                purpose="alternative"
                label={t`Replay seven-tile bonus`}
                dataSet={{ action: 'practice-bonus' }}
                continuation={launcher}
                run={() => setDrill(suggestion())}
              />
            </Section>
          </Show>
          <ShownBoard
            position={props.position}
            draft={props.draft}
            random={props.random}
            suggestion={suggestion()}
          />
        </>
      }
    >
      {(active) => (
        <WordTilesDrill
          definition={active().definition}
          lexicon={props.draft.lexicon}
          close={back}
        />
      )}
    </Show>
  );
}

function ShownBoard(props: {
  draft: WordTilesDraft;
  position: WordTilesPosition;
  random: () => number;
  suggestion: ReturnType<typeof suggestedPlacement>;
}): JSX.Element {
  const recent = lastMove.use();
  const points = tilePoints.use();
  const bonuses = bonusLabels.use();
  const pending = createMemo(() =>
    props.position.pending
      ? suggestedPlacement(props.position, props.position.pending)
      : null
  );
  const overlay = () => pending() ?? props.suggestion;
  const cells = createDraftCells(
    () =>
      overlay()
        ? { ...props.position, board: overlay()?.board ?? props.position.board }
        : props.position,
    () => props.draft.candidate(),
    () => props.draft.editable(),
    () =>
      props.position.pending ??
      props.draft.props.suggested ??
      (recent() ? props.draft.props.lastAction : null)
  );
  const turn = seatTurn(props, cells);
  const offer = createMemo(() => {
    const play = props.draft.over() ? null : pending();
    return play
      ? challengeOffer({
          draft: props.draft,
          words: play.words,
          points: play.points,
          ruleset: props.position.ruleset,
        })
      : null;
  });
  return (
    <>
      <LexiconRecovery draft={props.draft} />
      <WordPlay
        task="match"
        testId={props.draft.props.testId}
        cells={cells()}
        points={points()}
        bonuses={bonuses()}
        scoring={<FinalScoring game={props} />}
        finished={props.draft.over() || completedReplay(props.draft)}
        replay={props.draft.props.replay}
        turn={offer() ? heldRack(turn()) : turn()}
        offer={offer()}
      />
    </>
  );
}

type SeatTurn = ReturnType<ReturnType<typeof seatTurn>>;

function heldRack(turn: SeatTurn) {
  return turn === null
    ? null
    : {
        letters: turn.letters.map((letter) => ({ ...letter, enabled: false })),
        rules: { mode: 'observe' as const },
        controls: null,
      };
}

function DraftBoard(props: {
  draft: WordTilesDraft;
  random: () => number;
}): JSX.Element {
  const device = useSpaceSessionStatus();
  const draft = createMemo((): WordTilesDraft => {
    const source = props.draft;
    return {
      ...source,
      editable: () => !device?.readOnly && source.editable(),
      update: (change) => {
        if (!device?.readOnly && source.editable()) source.update(change);
      },
    };
  });
  return (
    <Show
      when={props.draft.position()}
      fallback={
        <Alert
          severity="warning"
          dataSet={{ testid: `${props.draft.props.testId}-unreadable` }}
        >
          <Section purpose="description">
            <Narrative
              purpose="body"
              update="urgent"
            >{t`This game cannot be shown by this app. Check your app version, install an available update, then reopen this game.`}</Narrative>
            <Destination
              purpose="recovery"
              href="/more/about"
              testId={`${props.draft.props.testId}-app-info`}
            >{t`Check app version`}</Destination>
          </Section>
        </Alert>
      }
    >
      {(position) => (
        <SeatBoard
          draft={draft()}
          position={position()}
          random={props.random}
        />
      )}
    </Show>
  );
}

function DraftControls(props: {
  draft: WordTilesDraft;
  position: WordTilesPosition;
  cells: Accessor<readonly LetterCell[]>;
}): JSX.Element {
  const testId = () => props.draft.props.testId;
  const bonuses = bonusLabels.use();
  return (
    <Show
      when={props.draft.props.hand !== null && props.draft.position() !== null}
    >
      <Section purpose="sequence">
        <Show when={props.draft.candidate().blankAt !== null}>
          <BlankChoice
            bonuses={bonuses()}
            testId={testId()}
            cells={props.cells()}
            index={props.draft.candidate().blankAt ?? 0}
            summary={t`Scores: ${props.position.scores
              .map(
                (score, index) =>
                  `${playerName(props.draft.props.seats, index)} ${score}`
              )
              .join(', ')}`}
            onCancel={() =>
              props.draft.update((c) =>
                c.blankAt === null ? c : pressCell(c, c.blankAt)
              )
            }
            onChoose={(letter) =>
              props.draft.update((c) => assignBlank(c, letter))
            }
          />
        </Show>
        <Show
          when={
            props.draft.editable() &&
            props.draft.candidate().blankAt === null &&
            props.draft.preview()
          }
        >
          {(preview) => (
            <WordTilesPreviewPanel
              preview={waitingPreview(props.draft, preview())}
              testId={testId()}
            />
          )}
        </Show>
      </Section>
    </Show>
  );
}

function waitingPreview(
  draft: WordTilesDraft,
  preview: WordTilesPreview
): WordTilesPreview {
  if (draft.props.drawToAnswer && preview.kind === 'none' && preview.prompt)
    return {
      ...preview,
      message: t`Answer the draw offer. Taking your turn declines it.`,
    };
  const candidate = draft.candidate();
  return !draft.props.interactive &&
    candidate.placed.length === 0 &&
    candidate.exchange === null
    ? {
        kind: 'none',
        playable: false,
        prompt: true,
        message: t`Plan your next word while you wait.`,
      }
    : preview;
}

type WordTilesSession = Required<GameFrameBoardSession<JSX.Element>>;

export type WordTilesSessionInputs = {
  readonly lexicon: WordTilesDraft['lexicon'];
  readonly random: () => number;
};

export function createWordTilesSession(
  props: GameBoardProps,
  inputs: WordTilesSessionInputs
): WordTilesSession {
  const draft = createWordTilesDraft(props, inputs.lexicon);
  return {
    Board: () => <DraftBoard draft={draft} random={inputs.random} />,
    actions: () => [],
    controls: () => null,
    line: () => null,
  };
}

export type WordTilesBoardViewProps = GameBoardProps & {
  /** The word list the position pins: loading, ready, or unavailable. */
  readonly lexicon: LexiconState;
  readonly onRetryLexicon: () => void;
  /** Shuffles the rack. */
  readonly random: () => number;
};

/**
 * The whole Word Tiles session as one board, presentational: the board,
 * the seat's rack (or a watcher's note), the draft's preview and blank
 * chooser, and its actions. `WordTilesBoard` loads the word list and
 * supplies the shuffle.
 */
export function WordTilesBoardView(
  props: WordTilesBoardViewProps
): JSX.Element {
  const session = createWordTilesSession(props, {
    lexicon: {
      state: () => props.lexicon,
      retry: () => props.onRetryLexicon(),
    },
    random: () => props.random(),
  });
  return <session.Board />;
}

function LexiconRecovery(props: { draft: WordTilesDraft }): JSX.Element {
  return (
    <Show when={props.draft.lexicon.state().status === 'unavailable'}>
      <Alert severity="warning">
        <Narrative
          purpose="body"
          update="event"
        >{t`The word list could not load. Your draft is kept. Reload it to preview words, or play for the game to check them.`}</Narrative>
        <Section purpose="navigation">
          <Action
            purpose="alternative"
            label={t`Reload word list`}
            dataSet={{ testid: `${props.draft.props.testId}-lexicon-retry` }}
            run={props.draft.lexicon.retry}
          />
        </Section>
      </Alert>
    </Show>
  );
}

function tileBag(draft: WordTilesDraft) {
  const position = draft.position();
  return position === null ? null : unseenTiles(position, draft.props.hand);
}

function createLocalActions(props: {
  draft: WordTilesDraft;
  random: () => number;
}) {
  const [bagOpen, setBagOpen] = createSignal(false);
  const confirmation = useMoveConfirmation({
    testId: () => props.draft.props.testId,
    playSummary: () => props.draft.preview()?.message ?? '',
  });
  const bag = createMemo(() => tileBag(props.draft));
  const actions = createMemo(() =>
    wordTilesActions(props.draft, props.random, {
      onOpenTileBag: () => setBagOpen(true),
    })
      .filter(
        (action) =>
          action.id !== 'submit' || props.draft.candidate().exchange === null
      )
      .map((action) => ({
        id: action.id,
        label: action.label,
        testId: `${props.draft.props.testId}-${action.id}`,
        onPress: confirmation.guard(action.id, action.run),
        disabled: !action.enabled,
      }))
  );
  const submit = () => {
    const play = actions().find((action) => action.id === 'submit');
    if (play && !play.disabled) play.onPress();
  };
  const Commands = () => (
    <>
      <MoveChoices
        testId={props.draft.props.testId}
        actions={actions()}
        drawToAnswer={props.draft.props.drawToAnswer}
      />
      <Show when={bagOpen() ? bag() : null}>
        {(summary) => (
          <TileBagDrawer
            visible
            onClose={() => setBagOpen(false)}
            testId={props.draft.props.testId}
            bagCount={summary().bagCount}
            opponentRackCount={summary().opponentRackCount}
            vowels={summary().vowels}
            consonants={summary().consonants}
            blanks={summary().blanks}
            letters={summary().letters}
            history={playedWords(props.draft.props.playedMoves ?? [])}
            words={extractBoardWords(props.draft.position()?.board ?? '')}
            viewerSeated={props.draft.props.hand !== null}
          />
        )}
      </Show>
      <confirmation.Dialog />
    </>
  );
  return { submit, Commands };
}
