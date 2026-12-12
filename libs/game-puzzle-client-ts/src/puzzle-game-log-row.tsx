import type { PuzzleGameLogEntry } from '@libs/game-puzzle-shared-ts/stats';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { CircleCheckIcon, XIcon } from '@pkgs/ui-root-client-ts/icons';
import { MenuRow } from '@pkgs/ui-root-client-ts/menu-row';
import { useRelativeTimeLabel } from '@pkgs/ui-root-client-ts/relative-time';
import { Phrase } from '@pkgs/ui-root-client-ts/semantic-content';

import type { JSX } from '@solidjs/web';
import { Match, Show, Switch } from 'solid-js';

function formatSignedDelta(delta: number): string {
  if (delta > 0) return `+${delta}`;
  return String(delta);
}

function GameLogOutcome(props: {
  outcome: PuzzleGameLogEntry['outcome'];
}): JSX.Element {
  return (
    <Switch fallback={<Trans>Abandoned</Trans>}>
      <Match when={props.outcome === 'solved'}>
        <Trans>Solved</Trans>
      </Match>
      <Match when={props.outcome === 'failed'}>
        <Trans>Failed</Trans>
      </Match>
    </Switch>
  );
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
  const timeLabel = useRelativeTimeLabel(() => props.entry.at);
  const solved = () => props.entry.outcome === 'solved';
  return (
    <MenuRow
      dataSet={{ testid: `chess-game-log-row-${props.entry.puzzleId}` }}
      onClick={props.onClick}
      iconTone={solved() ? 'success' : 'danger'}
      leading={
        <Show when={solved()} fallback={<XIcon size="md" tone="destructive" />}>
          <CircleCheckIcon size="md" tone="success" />
        </Show>
      }
      title={
        <Phrase
          purpose="citation"
          testId={`chess-game-log-row-${props.entry.puzzleId}-title`}
        >
          <GameLogOutcome outcome={props.entry.outcome} />{' '}
          <Phrase purpose="reference" meaning="inactive">
            {props.entry.puzzleRating}
          </Phrase>
        </Phrase>
      }
      caption={timeLabel()}
      value={<GameLogChange entry={props.entry} />}
    />
  );
}
