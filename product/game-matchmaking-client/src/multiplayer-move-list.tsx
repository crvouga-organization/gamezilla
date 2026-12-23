import { t } from '@lingui/core/macro';
import {
  MoveRecord,
  type RecordedMove,
} from '@platform/game-ui-client/game-command';
import { Trans } from '@platform/lingui-solid-client/macro';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';

import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';
import type { MultiplayerMovesShown } from './multiplayer-game-view';

type ListProps = {
  readonly moves: MultiplayerMovesShown;
  /** Moves per numbered turn: the game's seats in rotation. */
  readonly perTurn: number;
  /** Shows the position after `ply` moves. */
  readonly onChoose: (ply: number) => void;
};

/**
 * The accepted moves in the game's notation, every move numbered on its own
 * line behind the look of the seat that made it, each one a position to
 * choose and the one on the board marked: the same record a game session
 * shows.
 */
export function MultiplayerMoveList(props: ListProps): JSX.Element {
  const moves = createMemo((): readonly RecordedMove[] =>
    props.moves.moves.map((move) => ({
      ply: move.ply,
      label: move.san,
      participant: move.participant,
      accessibleName: t`Show the position after ${move.name}`,
      testId: `multiplayer-move-${String(move.ply)}`,
    }))
  );
  return (
    <>
      <MoveRecord
        source="match"
        current={props.moves.shownPly}
        moves={moves()}
        onSelect={props.onChoose}
        heading={props.moves.heading}
        dataSet={{ testid: 'multiplayer-move-list' }}
      />
      <Show when={props.moves.moves.length === 0}>
        <Narrative purpose="metadata">
          <Trans>No moves yet.</Trans>
        </Narrative>
      </Show>
    </>
  );
}
