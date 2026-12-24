import type { PuzzleGameLogEntry } from '@product/game-puzzle-shared/stats';
import { Trans } from '@platform/lingui-solid-client/macro';
import { Entry } from '@platform/ui-semantic-client/semantic-collection';
import { Phrase } from '@platform/ui-semantic-client/semantic-content';
import { useEventTime } from '@platform/ui-semantic-client/semantic-status';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { PuzzleLogOutcome } from './puzzle-log-outcome';

function formatSignedDelta(delta: number): string {
  if (delta > 0) return `+${delta}`;
  return String(delta);
}

function GameLogChange(props: { entry: PuzzleGameLogEntry }): JSX.Element {
  return (
    <Phrase
      purpose="sequence"
      movement={{ delta: props.entry.delta, counted: props.entry.rated }}
      testId={`chess-game-log-row-${props.entry.puzzleId}-change`}
    >
      <Show when={props.entry.rated} fallback={<Trans>Unrated</Trans>}>
        {formatSignedDelta(props.entry.delta)}
      </Show>
    </Phrase>
  );
}

export type PuzzleGameLogRowProps = {
  entry: PuzzleGameLogEntry;
  onClick: () => void;
};

/**
 * One played puzzle: how it went and the puzzle's rating, when, and what it
 * did to the player's rating. A row of the game log panel.
 */
export function PuzzleGameLogRow(props: PuzzleGameLogRowProps): JSX.Element {
  const timeLabel = useEventTime(() => props.entry.at);
  const solved = () => props.entry.outcome === 'solved';
  return (
    <Entry
      behavior="open"
      dataSet={{ testid: `chess-game-log-row-${props.entry.puzzleId}` }}
      run={props.onClick}
      topic={solved() ? 'solved' : 'unsolved'}
      title={
        <PuzzleLogOutcome
          entry={props.entry}
          testId={`chess-game-log-row-${props.entry.puzzleId}-title`}
        />
      }
      description={timeLabel()}
      value={<GameLogChange entry={props.entry} />}
    />
  );
}
