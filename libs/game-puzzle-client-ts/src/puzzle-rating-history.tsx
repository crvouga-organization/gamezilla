import type { PuzzleGameLogEntry } from '@libs/game-puzzle-shared-ts/stats';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Narrative } from '@pkgs/ui-root-client-ts/semantic-content';
import { StackHorizontal, StackVertical } from '@pkgs/ui-root-client-ts/stack';
import { Surface } from '@pkgs/ui-root-client-ts/surface';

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
    <Surface kind="well" align="center" paddingX="sm" paddingY="xs">
      <Narrative
        purpose="value"
        testId={Handles.chessStatsRatingHistoryPoint(props.index)}
      >
        {props.entry.ratingAfter}
      </Narrative>
      <Narrative purpose="measurement" movement={{ delta: props.entry.delta }}>
        {signedDelta(props.entry.delta)}
      </Narrative>
    </Surface>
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
      <StackVertical gap="sm" self="stretch">
        <Narrative purpose="annotation">
          <Trans>Rating after each puzzle</Trans>
        </Narrative>
        <StackHorizontal wrap gap="sm">
          <For each={latest()}>
            {(entry, index) => <HistoryPoint entry={entry} index={index()} />}
          </For>
        </StackHorizontal>
      </StackVertical>
    </Show>
  );
}
