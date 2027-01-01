import { plural, t } from '@lingui/core/macro';
import { present } from '@platform/assert-shared/present';
import type { GameBoardProps } from '@platform/turn-game-shared/game-presentation';
import {
  Action,
  useContinuation,
  useStepNavigation,
} from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Selection } from '@platform/ui-semantic-client/semantic-selection';
import { Surface } from '@platform/ui-semantic-client/semantic-surface';
import { WordPlay } from '@product/game-board-ui-client/letters';
import { unknownWords } from '@product/word-tiles-shared/word-tiles-placement';
import type { WordTilesPosition } from '@product/word-tiles-shared/word-tiles-position';
import { INITIAL_WORD_TILES_PUZZLE_STATE } from '@product/word-tiles-shared/word-tiles-puzzle';
import {
  type ScoringPlay,
  scoringPlays,
} from '@product/word-tiles-shared/word-tiles-review';
import { createMemo, createSignal, For, Show } from 'solid-js';
import { boardCells } from './word-tiles-cells';
import type { WordTilesDraft } from './word-tiles-draft';
import { practicePuzzle } from './word-tiles-drill';
import { playerName } from './word-tiles-panels';
import { bonusLabels, tilePoints } from './word-tiles-preferences';
import { PuzzleBoard } from './word-tiles-puzzle-player-view';
import { wordDetail } from './word-tiles-score-detail';

function playLabel(play: ScoringPlay, seats: GameBoardProps['seats']) {
  const player = playerName(seats, play.before.turn);
  const points = plural(play.score.total, {
    one: '# point',
    other: '# points',
  });
  return t`Turn ${play.ply} · ${player} · ${points}`;
}

function ScoreDetails(props: {
  play: ScoringPlay;
  seats: GameBoardProps['seats'];
}) {
  return (
    <Section purpose="sequence">
      <Narrative purpose="instruction" update="event">
        {playLabel(props.play, props.seats)}
      </Narrative>
      <For each={props.play.score.words}>
        {(word) => (
          <Narrative purpose="body">
            {wordDetail(props.play.before, props.play.after.board, word)}
          </Narrative>
        )}
      </For>
      <Show when={props.play.score.bonus}>
        {(bonus) => (
          <Narrative purpose="body">{t`All seven tiles · +${bonus()}`}</Narrative>
        )}
      </Show>
      <Narrative purpose="metadata">
        {props.play.score.words.length > 1
          ? t`Each new word scores separately. A new bonus square counts in every word that uses it.`
          : t`Only newly covered squares give bonuses. Tiles already on the board keep their face value.`}
      </Narrative>
    </Section>
  );
}

function PlayNavigation(props: {
  plays: readonly ScoringPlay[];
  seats: GameBoardProps['seats'];
  index: number;
  select: (next: number) => void;
}) {
  const steps = useStepNavigation(() => props.plays.length);
  return (
    <Show when={props.plays.length > 1}>
      <Selection
        purpose="coordinate"
        label={t`Plays by score, highest first`}
        options={props.plays.map((entry, value) => ({
          value,
          label: [
            entry.score.words.map((word) => word.word).join(' + '),
            playLabel(entry, props.seats),
          ].join(' · '),
        }))}
        value={props.index}
        change={props.select}
        lookup
      />
      <Section purpose="navigation">
        <Action
          task="previous"
          purpose="alternative"
          label={t`Previous`}
          disabled={props.index === 0}
          continuation={steps.previous}
          run={() => steps.goTo(props.index - 1, props.select)}
        />
        <Action
          task="next"
          purpose="alternative"
          label={t`Next`}
          disabled={props.index === props.plays.length - 1}
          continuation={steps.next}
          run={() => steps.goTo(props.index + 1, props.select)}
        />
      </Section>
    </Show>
  );
}

function ReviewBoard(props: {
  play: ScoringPlay;
  before: boolean;
  testId: string;
}) {
  const points = tilePoints.use();
  const bonuses = bonusLabels.use();
  const cells = createMemo(() =>
    boardCells(
      props.before ? props.play.before : props.play.after,
      { placed: [] },
      false,
      props.before ? null : props.play.action
    )
  );
  return (
    <WordPlay
      task="match"
      testId={`${props.testId}-review`}
      cells={cells()}
      points={points()}
      bonuses={bonuses()}
      scoring={null}
      finished
      turn={null}
    />
  );
}

type ExplorerProps = {
  plays: readonly ScoringPlay[];
  seats: GameBoardProps['seats'];
  testId: string;
  lexicon: WordTilesDraft['lexicon'];
};

function usePracticePuzzle(props: ExplorerProps, play: () => ScoringPlay) {
  return createMemo(() => {
    const state = props.lexicon.state();
    const selected = play();
    if (state.status === 'unavailable')
      return { puzzle: null, reason: t`Practice needs the game's word list.` };
    if (
      state.status !== 'ready' ||
      state.lexicon.identity.key !== selected.before.lexicon
    )
      return {
        puzzle: null,
        reason: t`Checking this play against the game's word list…`,
      };
    const missing = unknownWords(selected.score, state.lexicon.has).join(', ');
    if (missing)
      return {
        puzzle: null,
        reason: t`The word list doesn't include ${missing}. This score stays in the game record, but practice requires every word to be listed.`,
      };
    const puzzle = practicePuzzle(selected);
    return {
      puzzle,
      reason: puzzle
        ? null
        : t`The tiles for this play could not be restored for practice.`,
    };
  });
}

function useScoringPractice() {
  const launcher = useContinuation({ reveal: true });
  const [active, setActive] = createSignal(false);
  function back() {
    setActive(false);
    launcher.resume();
  }
  return { launcher, active, back, start: () => setActive(true) };
}

function PracticeAction(props: {
  practice: ReturnType<typeof useScoringPractice>;
  reason: string | null;
  lexicon: ExplorerProps['lexicon'];
}) {
  return (
    <Show
      when={props.reason}
      fallback={
        <Action
          purpose="primary"
          label={t`Try another play`}
          continuation={props.practice.launcher}
          run={props.practice.start}
        />
      }
    >
      {(reason) => (
        <>
          <Narrative purpose="guidance" update="event">
            {reason()}
          </Narrative>
          <Show when={props.lexicon.state().status === 'unavailable'}>
            <Action
              purpose="alternative"
              label={t`Retry word list`}
              run={props.lexicon.retry}
            />
          </Show>
        </>
      )}
    </Show>
  );
}

function PlayExplorer(props: ExplorerProps) {
  const practice = useScoringPractice();
  const [index, setIndex] = createSignal(0);
  const [before, setBefore] = createSignal(false);
  const play = () => present(props.plays[index()], 'selected play');
  const target = usePracticePuzzle(props, play);
  function select(next: number) {
    setIndex(next);
    setBefore(false);
  }
  return (
    <Section purpose="description">
      <Show
        when={practice.active() && target().puzzle}
        keyed
        fallback={
          <>
            <PlayNavigation
              plays={props.plays}
              seats={props.seats}
              index={index()}
              select={select}
            />
            <ScoreDetails play={play()} seats={props.seats} />
            <Action
              label={before() ? t`Show the play` : t`Show board before play`}
              purpose="alternative"
              run={() => setBefore(!before())}
            />
            <PracticeAction
              practice={practice}
              reason={target().reason}
              lexicon={props.lexicon}
            />
            <ReviewBoard
              play={play()}
              before={before()}
              testId={props.testId}
            />
          </>
        }
      >
        {(attempt) => (
          <PuzzleBoard
            practice={{ play: play(), testId: `${props.testId}-practice` }}
            lexicon={props.lexicon.state()}
            puzzle={attempt}
            disabled={false}
            state={INITIAL_WORD_TILES_PUZZLE_STATE}
            onRetryLexicon={props.lexicon.retry}
            onReturnToLibrary={practice.back}
          />
        )}
      </Show>
    </Section>
  );
}

export function ScoringReview(
  props: Pick<
    GameBoardProps,
    'playedMoves' | 'testId' | 'completedReplay' | 'seats'
  > & {
    final: WordTilesPosition;
    lexicon: WordTilesDraft['lexicon'];
  }
) {
  const plays = createMemo(() =>
    scoringPlays(
      props.final,
      props.playedMoves?.map((move) => move.action ?? '') ?? [],
      props.completedReplay
    )
  );
  return (
    <Show when={plays().length ? plays() : null} keyed>
      {(entries) => (
        <ReviewButton
          lexicon={props.lexicon}
          plays={entries}
          seats={props.seats}
          testId={props.testId}
        />
      )}
    </Show>
  );
}

function ReviewButton(props: ExplorerProps) {
  const [open, setOpen] = createSignal(false);
  return (
    <>
      <Action
        task="review"
        purpose="alternative"
        opens="dialog"
        label={t`Review scoring plays`}
        run={() => setOpen(true)}
        dataSet={{ testid: `${props.testId}-review-scoring` }}
      />
      <Surface
        purpose="review"
        visible={open()}
        onClose={() => setOpen(false)}
        title={t`Scoring plays`}
        closeDataSet={{ testid: `${props.testId}-review-close` }}
      >
        <Show when={open()}>
          <PlayExplorer
            plays={props.plays}
            seats={props.seats}
            lexicon={props.lexicon}
            testId={props.testId}
          />
        </Show>
      </Surface>
    </>
  );
}
