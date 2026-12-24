import {
  CHESS_TURN_GAMES,
  chessGameShared,
} from '@product/chess-game-shared/chess-game';
import type { GameCommandContext } from '@product/spaces-shared/game';
import { mergeGameRouterEntries } from '@product/spaces-shared/game';
import type { Message } from '@platform/message-shared/message';
import { isMessageEnvelope } from '@platform/message-shared/message';
import { createComposedMessageRouter } from '@platform/message-shared/router';
import { defineRoom } from '@platform/room-shared/module';
import type {
  HandleResult,
  RoomCommand,
  RoomError,
  RoomModule,
  RoomState,
} from '@platform/room-shared/types';
import { ROOM_ERROR_TYPE } from '@platform/room-shared/types';
import type { Random } from '@platform/uuid-shared/create-id';

function reject(error: RoomError): HandleResult {
  return { ok: false, error };
}

const modules = [
  chessGameShared,
  ...chessGameShared.sharedModules.map((module) =>
    module.bind(CHESS_TURN_GAMES)
  ),
];

const commandRouter = createComposedMessageRouter<
  RoomState,
  GameCommandContext,
  HandleResult
>(mergeGameRouterEntries(modules.flatMap((module) => module.commandRouters)));

const eventReducer = createComposedMessageRouter<RoomState, void, RoomState>(
  mergeGameRouterEntries(modules.flatMap((module) => module.eventRouters))
);

export function createChessModule(
  random: Random
): RoomModule<RoomState, Message, Message, string> {
  return defineRoom<RoomState, Message, Message, string>({
    name: 'chess',
    initial(): RoomState {
      const state: RoomState = {};
      for (const module of modules) {
        Object.assign(state, module.initialState?.() ?? {});
      }
      return state;
    },
    decide(state, command: RoomCommand, identity): HandleResult {
      const msg = isMessageEnvelope(command.payload) ? command.payload : null;
      if (msg === null) {
        return reject({
          type: ROOM_ERROR_TYPE.invalidCommand,
          reason: 'not a message envelope',
        });
      }
      return commandRouter.dispatch(
        state,
        {
          identity,
          ts: command.ts,
          commandId: command.id,
          random,
          authority: true,
        },
        msg,
        (_s, _c, m) =>
          reject({
            type: ROOM_ERROR_TYPE.invalidCommand,
            reason: String(m.type),
          })
      );
    },
    reduce(state, event: Message): RoomState {
      const ev = isMessageEnvelope(event) ? event : null;
      if (ev === null) return state;
      return eventReducer.dispatch(state, undefined, ev, (s) => s);
    },
  });
}
