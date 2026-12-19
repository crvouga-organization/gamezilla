import { parseAction } from '@libs/word-tiles-shared-ts/word-tiles-action';
import { encodePosition } from '@libs/word-tiles-shared-ts/word-tiles-position';
import {
  rackTileIds,
  withinInventory,
} from '@libs/word-tiles-shared-ts/word-tiles-puzzle';
import type { ScoringPlay } from '@libs/word-tiles-shared-ts/word-tiles-review';
import { BLANK } from '@libs/word-tiles-shared-ts/word-tiles-tiles';
import { plural, t } from '@lingui/core/macro';
import { BlankChoice, WordPlay } from '@pkgs/game-board-ui-client-ts/letters';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { createMemo, createSignal, For, Show, untrack } from 'solid-js';
import type { useWordTilesLexicon } from './use-word-tiles-lexicon';
import {
  assignBlank,
  newCandidate,
  pressCell,
  recallAll,
} from './word-tiles-candidate';
import { createDraftCells, rackTiles } from './word-tiles-cells';
import { bonusLabels, tilePoints } from './word-tiles-preferences';
import {
  previewCandidate,
  scoreLine,
  type WordTilesPreview,
} from './word-tiles-preview';
import { wordDetail } from './word-tiles-score-detail';
import { letterRules } from './word-tiles-turn';

export function practiceTiles(play: ScoringPlay) {
  const action = parseAction(play.action);
  if (action?.kind !== 'place') return null;
  const rack = action.placed
    .map((tile) => (tile.blank ? BLANK : tile.letter))
    .join('');
  return withinInventory({ board: play.before.board, rack })
    ? rackTileIds(rack)
    : null;
}

type PracticeProps = {
  readonly play: ScoringPlay;
  readonly lexicon: ReturnType<typeof useWordTilesLexicon>;
  readonly tiles: readonly number[];
  readonly testId: string;
  readonly back: () => void;
};

type Score = Extract<WordTilesPreview, { kind: 'score' }>;

function comparison(original: ScoringPlay, score: Score) {
  if (score.board === original.after.board)
    return t`You found the original play. Try a different square or word.`;
  const delta = score.total - original.score.total;
  if (delta === 0) return t`A different play for the same score.`;
  if (delta > 0)
    return plural(delta, {
      one: 'You beat the original by # point.',
      other: 'You beat the original by # points.',
    });
  return plural(-delta, {
    one: '# point below the original. Try a bonus square or a crossing.',
    other: '# points below the original. Try a bonus square or a crossing.',
  });
}

function Feedback(props: { play: ScoringPlay; preview: WordTilesPreview }) {
  const checked = () => {
    const preview = props.preview;
    return preview.kind === 'score' && preview.checked && preview.playable
      ? preview
      : null;
  };
  return (
    <Show
      when={checked()}
      fallback={
        <Narrative purpose="guidance" update="event">
          {props.preview.message}
        </Narrative>
      }
    >
      {(score) => (
        <Section purpose="sequence">
          <Narrative purpose="instruction" update="event">
            {score().message} · {comparison(props.play, score())}
          </Narrative>
          <For each={score().words}>
            {(word) => (
              <Narrative purpose="body">
                {wordDetail(props.play.before.board, score().board, word)}
              </Narrative>
            )}
          </For>
        </Section>
      )}
    </Show>
  );
}

function WordListStatus(props: { unavailable: boolean; retry: () => void }) {
  return (
    <Section purpose="unit">
      <Show
        when={props.unavailable}
        fallback={
          <Narrative
            purpose="guidance"
            update="event"
          >{t`Loading the word list…`}</Narrative>
        }
      >
        <Narrative
          purpose="guidance"
          update="event"
        >{t`The word list could not load. Your tiles are kept.`}</Narrative>
        <Action label={t`Retry word list`} run={props.retry} />
      </Show>
    </Section>
  );
}

function createPractice(props: PracticeProps) {
  const before = () => props.play.before;
  const [candidate, setCandidate] = createSignal(
    untrack(() => newCandidate(encodePosition(before()), props.tiles.join(',')))
  );
  const editable = () => true;
  const cells = createDraftCells(before, candidate, editable);
  const preview = createMemo(() =>
    previewCandidate(before(), candidate(), props.lexicon.state())
  );
  const rules = createMemo(() =>
    letterRules(candidate, editable, setCandidate)
  );
  const turn = {
    get letters() {
      return rackTiles(candidate(), true);
    },
    get rules() {
      return rules();
    },
    controls: {
      get commands() {
        return (
          <Action
            label={t`Recall tiles`}
            disabled={!candidate().placed.length}
            run={() => setCandidate(recallAll)}
          />
        );
      },
      get response() {
        return (
          <Show
            when={props.lexicon.state().status === 'ready'}
            fallback={
              <WordListStatus
                unavailable={props.lexicon.state().status === 'unavailable'}
                retry={props.lexicon.retry}
              />
            }
          >
            <Feedback play={props.play} preview={preview()} />
          </Show>
        );
      },
    },
  };
  return { cells, candidate, setCandidate, turn };
}

export function PracticePlay(props: PracticeProps) {
  const points = tilePoints.use();
  const bonuses = bonusLabels.use();
  const { cells, candidate, setCandidate, turn } = createPractice(props);
  const original = () => scoreLine(props.play.score);
  return (
    <WordPlay
      task="puzzle"
      testId={props.testId}
      cells={cells()}
      points={points()}
      bonuses={bonuses()}
      finished={false}
      turn={turn}
      progress={
        <Section purpose="sequence">
          <Action
            purpose="alternative"
            label={t`Back to scoring plays`}
            run={props.back}
          />
          <Narrative purpose="instruction">{t`Turn ${props.play.ply} · Original play · ${original()}`}</Narrative>
          <Narrative purpose="body">{t`Try to match or beat this score using only the tiles played that turn. The game stays unchanged.`}</Narrative>
        </Section>
      }
      blank={
        <Show when={candidate().blankAt !== null}>
          <BlankChoice
            bonuses={bonuses()}
            testId={props.testId}
            cells={cells()}
            index={candidate().blankAt ?? 0}
            summary={original()}
            onCancel={() =>
              setCandidate((c) =>
                c.blankAt === null ? c : pressCell(c, c.blankAt)
              )
            }
            onChoose={(letter) => setCandidate((c) => assignBlank(c, letter))}
          />
        </Show>
      }
    />
  );
}
