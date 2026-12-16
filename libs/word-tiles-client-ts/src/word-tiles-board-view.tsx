import { finalScoring } from '@libs/word-tiles-shared-ts/word-tiles-play';
import type { WordTilesPosition } from '@libs/word-tiles-shared-ts/word-tiles-position';
import { t } from '@lingui/core/macro';
import { BlankChoice, WordPlay } from '@pkgs/game-board-ui-client-ts/letters';
import { useResultReveal } from '@pkgs/game-ui-client-ts/game-activity';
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
import { createMemo, For, Show } from 'solid-js';
import type { LexiconState } from './use-word-tiles-lexicon';
import { wordTilesActions } from './word-tiles-actions';
import {
  assignBlank,
  candidateProposal,
  pressCell,
} from './word-tiles-candidate';
import { boardCells, createDraftCells, rackTiles } from './word-tiles-cells';
import {
  type MoveConfirmation,
  useMoveConfirmation,
} from './word-tiles-confirmation';
import { createWordTilesDraft, type WordTilesDraft } from './word-tiles-draft';
import { seatName, WordTilesPreviewPanel } from './word-tiles-panels';
import { bonusLabels, lastMove, tilePoints } from './word-tiles-preferences';
import type { WordTilesPreview } from './word-tiles-preview';
import { letterRules } from './word-tiles-turn';
import { draftLiveScore } from './word-tiles-typing';

function seatCommands(props: {
  draft: WordTilesDraft;
  position: WordTilesPosition;
  random: () => number;
  confirmation: MoveConfirmation;
}) {
  return {
    get commands() {
      return (
        <LocalActions
          draft={props.draft}
          random={props.random}
          confirmation={props.confirmation}
        />
      );
    },
    get response() {
      return <DraftControls draft={props.draft} position={props.position} />;
    },
  };
}

function trySubmitDraft(
  draft: WordTilesDraft,
  confirmation: MoveConfirmation
): boolean {
  const candidate = draft.candidate();
  if (
    !draft.editable() ||
    !draft.props.interactive ||
    candidate.selected !== null ||
    candidate.exchange !== null ||
    candidate.placed.length === 0 ||
    !(draft.preview()?.playable ?? false)
  )
    return false;
  const proposal = candidateProposal(candidate);
  if (proposal === null) return false;
  confirmation.guard('submit', () => draft.props.onAction(proposal))();
  return true;
}

function createSeatTurn(
  props: {
    draft: WordTilesDraft;
    position: WordTilesPosition;
    random: () => number;
  },
  confirmation: MoveConfirmation
) {
  const device = useSpaceSessionStatus();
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
        submit: () => trySubmitDraft(props.draft, confirmation),
      }
    )
  );
  const controls = () =>
    device?.readOnly ? null : seatCommands({ ...props, confirmation });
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
  const recent = lastMove.use();
  const points = tilePoints.use();
  const bonuses = bonusLabels.use();
  const revealed = useResultReveal(() => props.position.ended !== null);
  const confirmation = useMoveConfirmation({
    testId: () => props.draft.props.testId,
    playSummary: () => props.draft.preview()?.message ?? '',
  });
  const cells = createDraftCells(
    () => props.position,
    () => props.draft.candidate(),
    () => props.draft.editable(),
    {
      lastAction: () => (recent() ? props.draft.props.lastAction : null),
      suggested: () => props.draft.props.suggested,
      cursor: () => props.draft.cursor(),
    }
  );
  const liveScore = createMemo(() =>
    draftLiveScore(props.draft.candidate(), props.draft.preview())
  );
  const turn = createSeatTurn(props, confirmation);
  return (
    <>
      <LexiconRecovery draft={props.draft} />
      <WordPlay
        task="match"
        testId={props.draft.props.testId}
        cells={cells()}
        points={points()}
        bonuses={bonuses()}
        liveScore={liveScore()}
        scoring={
          <Show when={revealed()}>
            <FinalScoring game={props} />
          </Show>
        }
        finished={revealed() && props.position.ended !== null}
        turn={turn()}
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
            cells={boardCells(props.position, props.draft.candidate(), false)}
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
  confirmation: MoveConfirmation;
}): JSX.Element {
  const actions = createMemo(() =>
    wordTilesActions(props.draft, props.random).map((action) => ({
      id: action.id,
      label: action.label,
      testId: `${props.draft.props.testId}-${action.id}`,
      onPress: props.confirmation.guard(action.id, action.run),
      disabled: !action.enabled,
    }))
  );
  const directTools = () =>
    actions().filter((a) => a.id === 'recall' || a.id === 'shuffle');
  const choiceActions = () =>
    actions().filter(
      (a) =>
        a.id !== 'recall' &&
        a.id !== 'shuffle' &&
        (a.id !== 'submit' || props.draft.candidate().exchange === null)
    );
  return (
    <>
      <MoveChoices
        testId={props.draft.props.testId}
        actions={choiceActions()}
      />
      <Show when={directTools().length > 0}>
        <Section purpose="alternativeActions" name={t`Rack tools`}>
          <For each={directTools()}>
            {(tool) => (
              <Action
                purpose="alternative"
                task={tool.id === 'recall' ? 'cancel' : 'shuffle'}
                label={tool.label}
                disabled={tool.disabled}
                dataSet={{ testid: tool.testId, action: tool.id }}
                run={() => tool.onPress()}
              />
            )}
          </For>
        </Section>
      </Show>
      <props.confirmation.Dialog />
    </>
  );
}

function FinalScoring(props: {
  readonly game: { position: WordTilesPosition; draft: WordTilesDraft };
}) {
  const scores = createMemo(() =>
    finalScoring(props.game.position, props.game.draft.props.lastAction)
  );
  return (
    <Show when={scores().length}>
      <Section purpose="playDetails">
        <Section purpose="scoreDetails">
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
                {score.adjustment < 0 ? '−' : '+'} {Math.abs(score.adjustment)}{' '}
                = {score.total}
              </Narrative>
            )}
          </For>
        </Section>
      </Section>
    </Show>
  );
}
