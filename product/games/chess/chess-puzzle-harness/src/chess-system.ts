import type { RoomArgs } from '@platform/room-harness/args';
import { ROOM_ARGS, ROOM_DRAW } from '@platform/room-harness/args';
import {
  bootRoomHarness,
  roomSystemCatalog,
} from '@platform/room-harness/boot';
import type { RoomHarness } from '@platform/room-harness/harness';
import type { RoomApp } from '@platform/room-harness/scenario-app';
import { defineSystem } from '@platform/test-runtime-shared/define-system';
import { createChessModule } from '@product/chess-puzzle-harness/chess-module';

const ChessModule = createChessModule(() => 0);

const chessApp: RoomApp = {
  module: ChessModule,
  domainOpArbs: () => [],
  toPayload: () => {
    throw new Error('chess system: scripted pins only');
  },
};

export const chessSystem = defineSystem<RoomHarness, RoomArgs>({
  name: 'chess.puzzle',
  args: ROOM_ARGS,
  sample: ROOM_DRAW,
  create: (session, args) => bootRoomHarness(session, chessApp, args),
  ...roomSystemCatalog(),
});
