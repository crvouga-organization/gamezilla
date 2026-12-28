import { t } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { useSpaceSessionStatus } from '@platform/ui-semantic-client/semantic-session';
import { GameInformation } from '@product/game-ui-client/game-activity';
import {
  MoveRecord,
  type RecordedMove,
} from '@product/game-ui-client/game-command';
import { useReviewOffer } from '@product/game-ui-client/own-review';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import type {
  MultiplayerGameCommands,
  MultiplayerGameView,
  MultiplayerMovesShown,
} from './multiplayer-game-view';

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
  const moves = {
    get length() {
      return props.moves.moves.length;
    },
    at(index: number): RecordedMove | undefined {
      const move = props.moves.moves.at(index);
      if (!move) return undefined;
      const gameId = props.moves.gameId;
      return {
        ply: move.ply,
        label: move.san,
        participant:
          move.participant ??
          (gameId && move.side ? { gameId, side: move.side } : undefined),
        accessibleName: t`Show the position after ${move.name}`,
        testId: `multiplayer-move-${String(move.ply)}`,
      };
    },
  };
  return (
    <>
      <MoveRecord
        source="match"
        current={props.moves.shownPly}
        moves={moves}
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

export function MatchMoveMenu(props: {
  match: {
    game: MultiplayerGameView;
    commands: MultiplayerGameCommands;
    onMoves: () => void;
    boardPending?: boolean | undefined;
  };
}): JSX.Element {
  const device = useSpaceSessionStatus();
  const watching = () => device?.readOnly === true;
  useReviewOffer(
    () => watching() && props.match.game.moves !== null,
    () => props.match.onMoves
  );
  return (
    <Show when={!watching() && props.match.game.moves}>
      {(moves) => (
        <GameInformation
          topic="move-history"
          count={moves().moves.length}
          latest={moves().moves.at(-1)?.name}
          review={
            moves().moves.length > 0 ? () => props.match.onMoves() : undefined
          }
          testId="multiplayer-all-moves"
        >
          <GameInformation topic="match-moves">
            <MultiplayerMoveList
              moves={moves()}
              perTurn={props.match.game.players}
              onChoose={(ply) => {
                props.match.commands.chooseMove(ply);
                props.match.onMoves();
              }}
            />
          </GameInformation>
        </GameInformation>
      )}
    </Show>
  );
}
