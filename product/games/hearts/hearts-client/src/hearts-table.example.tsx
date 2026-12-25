import type { GameBoardProps } from '@platform/turn-game-shared/game-presentation';
import { GAME_SIDES } from '@platform/turn-game-shared/game-rules';
import {
  type GameTableStory,
  renderGameTable,
} from '@product/game-session-client/game-frame-table.example';
import { cardLabel } from '@product/hearts-shared/hearts-cards';
import { decodeHearts } from '@product/hearts-shared/hearts-position';
import type { JSX } from '@solidjs/web';
import { merge } from 'solid-js';
import { heartsPresentation } from './hearts-presentation';

export function heartsMoves(position: string): readonly string[] {
  return decodeHearts(position)?.plays.map(cardLabel) ?? [];
}

export function heartsTableStory(
  table: GameTableStory,
  position: () => string
): GameTableStory {
  return merge({ seatedMoves: false }, table, {
    get moves() {
      return table.moves ?? heartsMoves(position());
    },
  });
}

export function renderHeartsTable(
  args: GameBoardProps,
  context: Parameters<typeof renderGameTable>[3]
): JSX.Element {
  const shown = heartsTableStory(
    context.parameters.table ?? {},
    () => args.position
  );
  return renderGameTable(
    { gameId: 'hearts', presentation: heartsPresentation },
    GAME_SIDES,
    args,
    {
      ...context,
      parameters: {
        ...context.parameters,
        table: shown,
      },
    }
  );
}
