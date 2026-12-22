import type { TurnHarnessGame } from '@libs/game-session-harness-ts/harness-game';
import { GameSessionAvailableAttr } from '@libs/game-session-shared-ts/game-session-availability';
import type { GameSessionInput } from '@libs/game-session-shared-ts/game-session-choice';
import { ChangeGameSession } from '@libs/game-session-shared-ts/game-session-commands';
import type { GameSession } from '@libs/game-session-shared-ts/game-session-state';
import { GameSessionsAttr } from '@libs/game-session-shared-ts/game-session-state';
import { SpaceMembersRoomAttr } from '@libs/spaces-shared-ts/space-members-messages';
import { present } from '@pkgs/assert-root-shared-ts/present';
import type { Session } from '@pkgs/harness-root-shared-ts/runtime-types';
import type { Message } from '@pkgs/message-shared-ts/message';
import type { RoomError, RoomState } from '@pkgs/room-root-shared-ts/types';
import type { GameSide } from '@pkgs/turn-game-shared-ts/game-rules';
import { gameSides } from '@pkgs/turn-game-shared-ts/game-rules';
import type { DrawTalk, Expected } from './draw-offer';
import { NO_DRAW_TALK } from './draw-offer';
import type { TableFault, TableRoom } from './table-room';
import { openRoom } from './table-room';

export const PEOPLE = ['ann', 'bob', 'cat', 'dan'] as const;
export const WATCHER = 'eve';

export type Ply = {
  readonly side: GameSide | null;
  readonly action: string;
  readonly label: string;
  readonly before: string;
  readonly after: string;
  readonly turn: GameSide;
  readonly finished: boolean;
  readonly outcome: string;
};

export type Attempt = {
  readonly kind: string;
  readonly side: GameSide | null;
  readonly text: string;
  readonly expected: Expected;
  readonly accepted: boolean;
  readonly reason: string;
  readonly finishedBefore: boolean;
  readonly before: string;
  readonly after: string;
  readonly added: number;
  readonly prediction: string;
};

export type Undo = {
  readonly expected: Ply;
  readonly shown: Pick<GameSession, 'fen' | 'turn'>;
  readonly moves: readonly string[];
};

export type DrawAnswer = {
  readonly text: string;
  readonly expected: string;
  readonly shown: string;
};

export type Device = {
  readonly room: TableRoom;
  readonly state: RoomState;
};

export type Table = {
  readonly session: Session;
  readonly game: TurnHarnessGame;
  readonly fault: TableFault;
  readonly devices: Map<string, Device>;
  readonly plies: Ply[];
  readonly attempts: Attempt[];
  readonly undone: Undo[];
  readonly drawAnswers: DrawAnswer[];
  readonly seen: Set<string>;
  room: TableRoom;
  state: RoomState;
  sent: number;
  random: () => number;
  latest: { readonly person: string; readonly input: GameSessionInput } | null;
  drawTalk: DrawTalk;
  configured: boolean;
  restarts: number;
  tried: number;
  note: string;
};

export function currentGame(state: RoomState): GameSession {
  return present(
    GameSessionsAttr.from(state).current,
    'a table always has a game'
  );
}

export function seatedSides(table: Table): readonly GameSide[] {
  return gameSides(table.room.rules);
}

export function personAt(table: Table, side: GameSide): string {
  return currentGame(table.state)[side].person;
}

export function deviceOf(table: Table, person: string): Device {
  return present(
    table.devices.get(person),
    'everyone at the table has a device'
  );
}

export function tableText(table: Table): string {
  return JSON.stringify([
    table.state,
    [...table.devices.values()].map(({ state }) => state),
  ]);
}

function refusalOf(error: RoomError): string {
  return 'reason' in error && error.reason !== undefined
    ? error.reason
    : String(error.type);
}

type Command = {
  readonly person: string;
  readonly message: Message;
  readonly authority: boolean;
};

function contextOf(table: Table, { person, authority }: Command) {
  return {
    identity: person,
    ts: table.session.ports.clock.now(),
    commandId: `command-${String(table.sent)}`,
    random: table.random,
    authority,
  };
}

function decideOn({ room, state }: Device, table: Table, command: Command) {
  try {
    return room.decide(state, contextOf(table, command), command.message);
  } catch (cause) {
    return cause instanceof Error ? cause : new Error(String(cause));
  }
}

function predict(table: Table, command: Command): string {
  const device = deviceOf(table, command.person);
  const result = decideOn(device, table, { ...command, authority: false });
  if (result instanceof Error) return `failed: ${result.message}`;
  if (!result.ok) return `refused: ${refusalOf(result.error)}`;
  if (result.events.length === 0) return 'nothing';
  return JSON.stringify(
    GameSessionsAttr.from(
      result.events.reduce(device.room.reduce, device.state)
    ).current
  );
}

export type Reply = {
  readonly accepted: boolean;
  readonly reason: string;
  readonly prediction: string;
};

function deliver(table: Table, event: Message): void {
  const audience = table.room.audience(event);
  table.state = table.room.reduce(table.state, event);
  for (const [reader, { room, state }] of table.devices)
    if (audience === null || audience.includes(reader))
      table.devices.set(reader, { room, state: room.reduce(state, event) });
}

export function send(
  table: Table,
  person: string,
  input: GameSessionInput
): Reply {
  const game = GameSessionsAttr.from(table.state).current;
  table.sent += 1;
  const command: Command = {
    person,
    authority: true,
    message: ChangeGameSession({
      ...input,
      gameId: game?.id ?? null,
      revision: game?.revision ?? 0,
    }),
  };
  const prediction =
    input.operation === 'move' || input.operation === 'commit'
      ? predict(table, command)
      : 'nothing';
  const result = table.room.decide(
    table.state,
    contextOf(table, command),
    command.message
  );
  if (!result.ok)
    return { accepted: false, reason: refusalOf(result.error), prediction };
  for (const event of result.events) deliver(table, event);
  return { accepted: true, reason: '', prediction };
}

export function mustSend(
  table: Table,
  person: string,
  input: GameSessionInput
): void {
  const { accepted, reason } = send(table, person, input);
  if (!accepted)
    throw new Error(`${person} could not ${input.operation}: ${reason}`);
}

export function openTable(
  session: Session,
  game: TurnHarnessGame,
  fault: TableFault
): Table {
  const room = openRoom(game.shared, fault);
  const readers = [...PEOPLE.slice(0, gameSides(room.rules).length), WATCHER];
  const state: RoomState = {
    ...room.initial(),
    ...SpaceMembersRoomAttr.seats(
      Object.fromEntries(
        readers.map((person) => [person, { joinedAt: '2026-01-01' }])
      )
    ),
    ...GameSessionAvailableAttr(true),
  };
  return {
    session,
    game,
    fault,
    room,
    state,
    devices: new Map(
      readers.map((reader) => [
        reader,
        { room: openRoom(game.shared, fault), state },
      ])
    ),
    plies: [],
    attempts: [],
    undone: [],
    drawAnswers: [],
    seen: new Set(),
    sent: 0,
    random: session.ports.random,
    latest: null,
    drawTalk: NO_DRAW_TALK,
    configured: false,
    restarts: 0,
    tried: 0,
    note: 'open',
  };
}
