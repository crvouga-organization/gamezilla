import { finalScoring } from '@libs/word-tiles-shared-ts/word-tiles-play';
import type { WordTilesPosition } from '@libs/word-tiles-shared-ts/word-tiles-position';
import { challengeMode } from '@libs/word-tiles-shared-ts/word-tiles-settings';
import {
  extractBoardWords,
  unseenTiles,
} from '@libs/word-tiles-shared-ts/word-tiles-tracker';
import { t } from '@lingui/core/macro';
import {
  BlankChoice,
  type LetterCell,
  TileBagDrawer,
  WordPlay,
} from '@pkgs/game-board-ui-client-ts/letters';
import type { GameFrameBoardSession } from '@pkgs/turn-game-shared-ts/game-frame';
import type { GameBoardProps } from '@pkgs/turn-game-shared-ts/game-presentation';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import {
  Destination,
  Narrative,
} from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { MoveChoices } from '@pkgs/ui-semantic-client-ts/semantic-selection';
import { useSpaceSessionStatus } from '@pkgs/ui-semantic-client-ts/semantic-session';
import { Alert, Alerts } from '@pkgs/ui-semantic-client-ts/semantic-state';
import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo, createSignal, For, Show } from 'solid-js';
import type { LexiconState } from './use-word-tiles-lexicon';
import { wordTilesActions } from './word-tiles-actions';
import {
  assignBlank,
  candidateProposal,
  pressCell,
} from './word-tiles-candidate';
import { createDraftCells, rackTiles } from './word-tiles-cells';
import { useMoveConfirmation } from './word-tiles-confirmation';
import { createWordTilesDraft, type WordTilesDraft } from './word-tiles-draft';
import { suggestedPlacement, WordTilesDrill } from './word-tiles-drill';
import { seatName, WordTilesPreviewPanel } from './word-tiles-panels';
import {
  bonusLabels,
  confirmMoves,
  lastMove,
  tilePoints,
} from './word-tiles-preferences';
import type { WordTilesPreview } from './word-tiles-preview';
import { ScoringReview } from './word-tiles-scoring-review';
import { letterRules } from './word-tiles-turn';
import { playedWords } from './word-tiles-word-history';

function seatCommands(props: {
  draft: WordTilesDraft;
  position: WordTilesPosition;
  cells: Accessor<readonly LetterCell[]>;
  random: () => number;
}) {
  return {
    get commands() {
      return <LocalActions draft={props.draft} random={props.random} />;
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
function submitTypedCandidate(
  draft: WordTilesDraft,
  confirmMode: string
): void {
  const candidate = draft.candidate();
  if (
    confirmMode === 'all' ||
    !draft.props.interactive ||
    candidate.exchange !== null ||
    !(draft.preview()?.playable ?? false)
  )
    return;
  const proposal = candidateProposal(candidate);
  if (proposal !== null) draft.props.onAction(proposal);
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
  const confirmMode = confirmMoves.use();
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
        submit: () => submitTypedCandidate(props.draft, confirmMode()),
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
          random: props.random,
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
          close={() => setDrill(null)}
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
  return (
    <>
      <LexiconRecovery draft={props.draft} />
      <Show when={pending()}>
        {(offer) => (
          <ChallengePrompt
            draft={props.draft}
            words={offer().words}
            points={offer().points}
            ruleset={props.position.ruleset}
          />
        )}
      </Show>
      <WordPlay
        task="match"
        testId={props.draft.props.testId}
        cells={cells()}
        points={points()}
        bonuses={bonuses()}
        scoring={<FinalScoring game={props} />}
        finished={props.position.ended !== null || completedReplay(props.draft)}
        turn={props.position.pending ? null : turn()}
      />
    </>
  );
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
              .map((score, index) => `${seatName(index)} ${score}`)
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
    <Alerts scope="play" lifetime="condition">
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
    </Alerts>
  );
}

function LocalActions(props: {
  draft: WordTilesDraft;
  random: () => number;
}): JSX.Element {
  const [bagOpen, setBagOpen] = createSignal(false);
  const confirmation = useMoveConfirmation({
    testId: () => props.draft.props.testId,
    playSummary: () => props.draft.preview()?.message ?? '',
  });
  const bag = createMemo(() => {
    const position = props.draft.position();
    return position === null
      ? null
      : unseenTiles(position, props.draft.props.hand);
  });
  return (
    <>
      <MoveChoices
        testId={props.draft.props.testId}
        actions={wordTilesActions(props.draft, props.random, {
          onOpenTileBag: () => setBagOpen(true),
        })
          .filter(
            (action) =>
              action.id !== 'submit' ||
              props.draft.candidate().exchange === null
          )
          .map((action) => ({
            id: action.id,
            label: action.label,
            testId: `${props.draft.props.testId}-${action.id}`,
            onPress: confirmation.guard(action.id, action.run),
            disabled: !action.enabled,
          }))}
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
}

function completedReplay(draft: WordTilesDraft) {
  return draft.props.completedReplay === true && !draft.props.interactive;
}

function FinalScoring(props: {
  readonly game: { position: WordTilesPosition; draft: WordTilesDraft };
}) {
  const scores = createMemo(() =>
    finalScoring(props.game.position, props.game.draft.props.lastAction)
  );
  return (
    <Show
      when={
        props.game.position.ended !== null || completedReplay(props.game.draft)
      }
    >
      <Section purpose="playDetails">
        <Section purpose="scoreDetails">
          <Show when={scores().length}>
            <Narrative purpose="instruction">{t`Final scoring`}</Narrative>
            <Narrative purpose="metadata">
              {props.game.position.ended === 'out'
                ? t`Unplayed points go to the player who emptied their rack.`
                : t`After six scoreless turns, each player loses the points left on their rack.`}
            </Narrative>
            <For each={scores()}>
              {(score, index) => (
                <Narrative purpose="body">
                  {seatName(index())} · {score.before}{' '}
                  {score.adjustment < 0 ? '−' : '+'}{' '}
                  {Math.abs(score.adjustment)} = {score.total}
                </Narrative>
              )}
            </For>
          </Show>
          <ScoringReview
            final={props.game.position}
            completedReplay={completedReplay(props.game.draft)}
            playedMoves={props.game.draft.props.playedMoves}
            lexicon={props.game.draft.lexicon}
            testId={props.game.draft.props.testId}
          />
        </Section>
      </Section>
    </Show>
  );
}

function challengeRisk(ruleset: string): string {
  switch (challengeMode(ruleset)) {
    case 'double':
      return t`If every word is valid, you lose your turn.`;
    case 'five':
      return t`If every word is valid, the player earns five extra points.`;
    default:
      return t`There is no penalty for challenging a valid word.`;
  }
}
function ChallengePrompt(props: {
  draft: WordTilesDraft;
  words: string;
  points: number;
  ruleset: string;
}) {
  return (
    <Section purpose="description">
      <Narrative purpose="body" update="urgent">
        {t`${props.words} for ${props.points} points. A successful challenge removes the play.`}{' '}
        {challengeRisk(props.ruleset)}
      </Narrative>
      <Show
        when={props.draft.props.interactive && props.draft.props.hand !== null}
      >
        <Section purpose="navigation">
          <Action
            purpose="alternative"
            label={t`Accept play`}
            dataSet={{ testid: props.draft.props.testId + '-accept' }}
            run={() => props.draft.props.onAction('accept')}
          />
          <Action
            purpose="alternative"
            label={t`Challenge words`}
            dataSet={{ testid: props.draft.props.testId + '-challenge' }}
            run={() => props.draft.props.onAction('challenge')}
          />
        </Section>
      </Show>
    </Section>
  );
}
