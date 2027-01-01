import type { GameFrameBoardProps } from '@platform/turn-game-shared/game-frame';
import {
  type GameTableStory,
  renderGameTable,
} from '@product/game-session-client/game-frame-table.example';
import { decodePosition } from '@product/word-tiles-shared/word-tiles-position';
import { seatSides } from '@product/word-tiles-shared/word-tiles-ruleset';
import {
  createWordTilesSession,
  type WordTilesBoardViewProps,
} from './word-tiles-board-view';
import { wordTilesFrame } from './word-tiles-frame';
import { wordTilesGameClient } from './word-tiles-game-client';

export function renderWordTilesTable(
  args: WordTilesBoardViewProps & { readonly moves?: readonly string[] },
  context: {
    readonly parameters: Readonly<Record<string, unknown>> & {
      readonly table?: GameTableStory;
    };
  }
) {
  const seats = decodePosition(args.position)?.seats ?? 2;
  const presentation = {
    ...wordTilesGameClient.presentation,
    frame: {
      ...wordTilesFrame(seats),
      createBoard: (board: GameFrameBoardProps) =>
        createWordTilesSession(board, {
          lexicon: {
            state: () => args.lexicon,
            retry: () => args.onRetryLexicon(),
          },
          random: () => args.random(),
        }),
    },
  };
  return renderGameTable(
    { gameId: 'word-tiles', presentation: presentation },
    seatSides(seats),
    args,
    {
      parameters: {
        ...context.parameters,
        table: {
          ...context.parameters.table,
          get drawOfferedBy() {
            return args.drawToAnswer
              ? context.parameters.table?.drawOfferedBy
              : undefined;
          },
          get turn() {
            const table = decodePosition(args.position);
            return table === null
              ? null
              : (seatSides(seats)[table.turn] ?? null);
          },
          get moves() {
            return args.moves ?? context.parameters.table?.moves;
          },
        },
      },
    }
  );
}
