import { expect } from 'bun:test';
import type { ShownMultiplayerBoard } from '@product/chess-root-harness/chess-multiplayer-board';
import { shownMultiplayerBoard } from '@product/chess-root-harness/chess-multiplayer-board';
import { CHESS_GAME_ID } from '@product/chess-root-harness/chess-playable';
import {
  bothBoards,
  viewerOf,
} from '@product/game-matchmaking-harness/matched-game-world';
import { openFindingAnOpponent } from '@product/game-matchmaking-harness/opponent-seeking';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';

const SHOWN_FIELDS: Record<keyof ShownMultiplayerBoard, true> = {
  gameId: true,
  facing: true,
  pieces: true,
  canMovePiece: true,
  earlierPosition: true,
  told: true,
};

function isShownField(key: string): key is keyof ShownMultiplayerBoard {
  return Object.hasOwn(SHOWN_FIELDS, key);
}

export async function ownBoardSeen(
  w: HarnessWorld,
  person: string,
  expected: {
    readonly [K in keyof ShownMultiplayerBoard]?:
      | ShownMultiplayerBoard[K]
      | undefined;
  }
): Promise<ShownMultiplayerBoard> {
  const actor = viewerOf(w, person);
  const named = Object.entries(expected).filter(
    ([, value]) => value !== undefined
  );
  const wanted = {
    ...Object.fromEntries(named),
    gameId: (await bothBoards(w)).id,
  };
  await w.s.apply(openFindingAnOpponent, actor, CHESS_GAME_ID);
  await w.s.until((s) => shownMultiplayerBoard(s, actor), {
    pred: (shown) =>
      Object.entries(wanted).every(
        ([key, value]) => isShownField(key) && shown[key] === value
      ),
  });
  const shown = await w.s.read(shownMultiplayerBoard, actor);
  expect(shown).toMatchObject(wanted);
  return shown;
}
