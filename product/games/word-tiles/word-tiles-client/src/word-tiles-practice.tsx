import type { ScoringPlay } from '@product/word-tiles-shared/word-tiles-review';
import { plural, t } from '@lingui/core/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { For, Show } from 'solid-js';
import { scoreLine, type WordTilesPreview } from './word-tiles-preview';
import { wordDetail } from './word-tiles-score-detail';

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

export function PracticeFeedback(props: {
  play: ScoringPlay;
  preview: WordTilesPreview;
}) {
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
                {wordDetail(props.play.before, score().board, word)}
              </Narrative>
            )}
          </For>
        </Section>
      )}
    </Show>
  );
}

export function PracticeProgress(props: {
  play: ScoringPlay;
  back: () => void;
}) {
  const original = () => scoreLine(props.play.score);
  return (
    <Section purpose="sequence">
      <Action
        purpose="alternative"
        label={t`Back to scoring plays`}
        run={props.back}
      />
      <Narrative purpose="instruction">{t`Turn ${props.play.ply} · Original play · ${original()}`}</Narrative>
      <Narrative purpose="body">{t`Try to match or beat this score using only the tiles played that turn. The game stays unchanged.`}</Narrative>
    </Section>
  );
}
