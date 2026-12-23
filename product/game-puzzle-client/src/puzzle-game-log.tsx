import type { PuzzleGameLogEntry } from '@product/game-puzzle-shared/stats';
import { Trans } from '@platform/lingui-solid-client/macro';
import { Entries } from '@platform/ui-records-client/listing';
import { Empty } from '@platform/ui-semantic-client/semantic-state';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { PuzzleGameLogRow } from './puzzle-game-log-row';

export type PuzzleGameLogProps = {
  entries: readonly PuzzleGameLogEntry[];
  onSelectEntry: (entry: PuzzleGameLogEntry) => void;
};

/**
 * Every puzzle the player has played, newest first, as one panel of rows.
 * The log runs to thousands of plays, so only rows near the viewport are
 * drawn.
 */
export function PuzzleGameLog(props: PuzzleGameLogProps): JSX.Element {
  return (
    <Show
      when={props.entries.length > 0}
      fallback={
        <Empty
          scope="section"
          subject="history"
          title={<Trans>No puzzles played yet.</Trans>}
          body={<Trans>Solve a puzzle and it shows up here.</Trans>}
          dataSet={{ testid: 'chess-game-log-empty' }}
        />
      }
    >
      <Entries
        purpose="activity"
        items={props.entries}
        identify={(entry) =>
          `${entry.at}:${entry.puzzleId}:${entry.activityOrder ?? 'rated'}`
        }
        describe={(entry) => (
          <PuzzleGameLogRow
            entry={entry}
            onClick={() => props.onSelectEntry(entry)}
          />
        )}
      />
    </Show>
  );
}
