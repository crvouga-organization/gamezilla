import {
  bonusSquareAt,
  cellName,
  letterMultiplier,
} from '@libs/word-tiles-shared-ts/word-tiles-board';
import type { ScoredWord } from '@libs/word-tiles-shared-ts/word-tiles-placement';
import type { WordTilesPosition } from '@libs/word-tiles-shared-ts/word-tiles-position';
import {
  type ScoringPlay,
  scoringPlays,
} from '@libs/word-tiles-shared-ts/word-tiles-review';
import { letterPoints } from '@libs/word-tiles-shared-ts/word-tiles-tiles';
import { plural, t } from '@lingui/core/macro';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { WordPlay } from '@pkgs/game-board-ui-client-ts/letters';
import type { GameBoardProps } from '@pkgs/turn-game-shared-ts/game-presentation';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Selection } from '@pkgs/ui-semantic-client-ts/semantic-selection';
import { Surface } from '@pkgs/ui-semantic-client-ts/semantic-surface';
import { createMemo, createSignal, For, Show } from 'solid-js';
import { boardCells, squareName } from './word-tiles-cells';
import { seatName } from './word-tiles-panels';
import { bonusLabels, tilePoints } from './word-tiles-preferences';

function playLabel(play: ScoringPlay) {
  const player = seatName(play.before.turn);
  const points = plural(play.score.total, {
    one: '# point',
    other: '# points',
  });
  return t`Turn ${play.ply} · ${player} · ${points}`;
}

function wordDetail(play: ScoringPlay, word: ScoredWord) {
  const notes: string[] = [];
  const values = word.cells.map((cell) => {
    const tile = present(play.after.board[cell], 'played letter');
    const blank = tile !== tile.toUpperCase();
    const square = play.before.board[cell] === '.' ? bonusSquareAt(cell) : null;
    const name = cellName(cell);
    if (blank) notes.push(t`${name} blank scores 0`);
    if (square) notes.push(`${name} ${squareName(square)}`);
    const factor = letterMultiplier(square);
    const value = blank ? 0 : letterPoints(tile);
    return factor > 1 ? `${value} × ${factor}` : String(value);
  });
  const sum = values.join(' + ');
  const math = word.multiplier > 1 ? `(${sum}) × ${word.multiplier}` : sum;
  const direction = word.direction === 'across' ? t`across` : t`down`;
  return [
    `${word.word} ${direction}`,
    `${math} = ${word.points}`,
    ...notes,
  ].join(' · ');
}

function ScoreDetails(props: { play: ScoringPlay }) {
  return (
    <Section purpose="sequence">
      <Narrative purpose="instruction" update="event">
        {playLabel(props.play)}
      </Narrative>
      <For each={props.play.score.words}>
        {(word) => (
          <Narrative purpose="body">{wordDetail(props.play, word)}</Narrative>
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
  index: number;
  select: (next: number) => void;
}) {
  return (
    <Show when={props.plays.length > 1}>
      <Selection
        purpose="coordinate"
        label={t`Plays by score, highest first`}
        options={props.plays.map((entry, value) => ({
          value,
          label: [
            entry.score.words.map((word) => word.word).join(' + '),
            playLabel(entry),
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
          run={() => props.select(props.index - 1)}
        />
        <Action
          task="next"
          purpose="alternative"
          label={t`Next`}
          disabled={props.index === props.plays.length - 1}
          run={() => props.select(props.index + 1)}
        />
      </Section>
    </Show>
  );
}

function PlayExplorer(props: {
  plays: readonly ScoringPlay[];
  testId: string;
}) {
  const [index, setIndex] = createSignal(0);
  const [before, setBefore] = createSignal(false);
  const play = () => present(props.plays[index()], 'selected play');
  const points = tilePoints.use();
  const bonuses = bonusLabels.use();
  const cells = createMemo(() =>
    boardCells(
      before() ? play().before : play().after,
      { placed: [] },
      false,
      before() ? null : play().action
    )
  );
  function select(next: number) {
    setIndex(next);
    setBefore(false);
  }
  return (
    <Section purpose="description">
      <PlayNavigation plays={props.plays} index={index()} select={select} />
      <ScoreDetails play={play()} />
      <Action
        label={before() ? t`Show the play` : t`Show board before play`}
        purpose="alternative"
        run={() => setBefore(!before())}
      />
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
    </Section>
  );
}

export function ScoringReview(
  props: Pick<
    GameBoardProps,
    'publicActions' | 'testId' | 'completedReplay'
  > & {
    final: WordTilesPosition;
  }
) {
  const plays = createMemo(() =>
    scoringPlays(
      props.final,
      props.publicActions?.() ?? [],
      props.completedReplay
    )
  );
  return (
    <Show when={plays().length ? plays() : null} keyed>
      {(entries) => <ReviewButton plays={entries} testId={props.testId} />}
    </Show>
  );
}

function ReviewButton(props: {
  plays: readonly ScoringPlay[];
  testId: string;
}) {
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
        <PlayExplorer plays={props.plays} testId={props.testId} />
      </Surface>
    </>
  );
}
