import { t } from '@lingui/core/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import type { Relay } from '@product/word-tiles-shared/word-tiles-relay';

import { For, Show } from 'solid-js';
import type { LexiconState } from './use-word-tiles-lexicon';
import { scoreLine } from './word-tiles-preview';
import { PuzzleLexiconNotice } from './word-tiles-puzzle-status';

type RelayProps = {
  run: Relay | null;
  disabled: boolean;
  target: number;
  lexicon: LexiconState;
  shellOffersWayOn?: boolean | undefined;
  onRetryLexicon: () => void;
  onReturnToLibrary: () => void;
  onUndo: () => void;
};

function heading(run: Relay, target: number) {
  if (!run.finished)
    return t`Rack ${run.moves.length + 1} of 3 · ${run.total} / ${target} pts`;
  return run.total >= target
    ? t`Relay solved · ${run.total} / ${target} pts`
    : t`${run.total} / ${target} pts · ${target - run.total} short`;
}

function RelayDetails(props: { run: Relay }) {
  const next = () =>
    props.run.racks.slice(props.run.moves.length + 1).join(' · ');
  return (
    <Show
      when={props.run.finished}
      fallback={
        <Section purpose="unit">
          <Narrative purpose="annotation">
            {next()
              ? t`Up next · ${next()}`
              : t`Last rack · Make every point count`}
          </Narrative>
          <Show when={props.run.moves.length > 0}>
            <Narrative purpose="metadata">
              {props.run.moves
                .map(
                  (m) =>
                    `${m.score.words.map((w) => w.word).join(' + ')} +${m.score.total}`
                )
                .join(' · ')}
            </Narrative>
          </Show>
        </Section>
      }
    >
      <For each={props.run.moves}>
        {(move, index) => (
          <Narrative purpose="annotation">
            {props.run.racks[index()]} · {scoreLine(move.score)}
          </Narrative>
        )}
      </For>
    </Show>
  );
}

export function RelayStatus(props: RelayProps) {
  return (
    <Show
      when={props.run}
      fallback={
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
          <Narrative
            purpose="body"
            update="urgent"
          >{t`This relay cannot be read. Restart the puzzle.`}</Narrative>
        </Show>
      }
    >
      {(run) => (
        <Section purpose="heading">
          <Section purpose="relay">
            <Narrative
              purpose="instruction"
              update="event"
              dataSet={{ testid: 'relay-score' }}
            >
              {heading(run(), props.target)}
            </Narrative>
            <RelayDetails run={run()} />
          </Section>
          <Show
            when={run().finished && run().total >= props.target}
            fallback={
              <Show when={run().moves.length > 0}>
                <Action
                  purpose="alternative"
                  label={t`Undo play`}
                  disabled={props.disabled}
                  run={props.onUndo}
                />
              </Show>
            }
          >
            <Show when={props.shellOffersWayOn !== true}>
              <Action
                purpose="primary"
                label={t`Puzzle library`}
                run={props.onReturnToLibrary}
              />
            </Show>
          </Show>
        </Section>
      )}
    </Show>
  );
}
