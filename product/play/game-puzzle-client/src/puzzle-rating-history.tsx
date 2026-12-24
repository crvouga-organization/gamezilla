import type { PuzzleGameLogEntry } from '@product/game-puzzle-shared/stats';
import { Handles } from '@product/test-ids-shared/handles';
import { Trans } from '@platform/lingui-solid-client/macro';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';

import type { JSX } from '@solidjs/web';
import { createMemo, For, Show } from 'solid-js';

const RATING_HISTORY_LENGTH = 10;

function signedDelta(delta: number): string {
  return delta > 0 ? `+${delta}` : String(delta);
}

function HistoryPoint(props: {
  readonly entry: PuzzleGameLogEntry;
  readonly index: number;
}): JSX.Element {
  return (
    <Section purpose="sample">
      <Narrative
        purpose="value"
        testId={Handles.chessStatsRatingHistoryPoint(props.index)}
      >
        {props.entry.ratingAfter}
      </Narrative>
      <Narrative purpose="measurement" movement={{ delta: props.entry.delta }}>
        {signedDelta(props.entry.delta)}
      </Narrative>
    </Section>
  );
}

export type PuzzleRatingHistoryProps = {
  /** The game log, newest first; only its rated attempts are drawn. */
  readonly entries: readonly PuzzleGameLogEntry[];
};

/**
 * The player's rating after each of their latest rated puzzles, oldest on
 * the left, each with the change that puzzle made: how they are doing over
 * time, in numbers the sparkline only draws.
 */
export function PuzzleRatingHistory(
  props: PuzzleRatingHistoryProps
): JSX.Element {
  const latest = createMemo(() =>
    props.entries
      .filter((entry) => entry.rated)
      .slice(0, RATING_HISTORY_LENGTH)
      .reverse()
  );
  return (
    <Show when={latest().length > 0}>
      <Section purpose="progress">
        <Narrative purpose="annotation">
          <Trans>Rating after each puzzle</Trans>
        </Narrative>
        <Section purpose="metrics">
          <For each={latest()}>
            {(entry, index) => <HistoryPoint entry={entry} index={index()} />}
          </For>
        </Section>
      </Section>
    </Show>
  );
}
