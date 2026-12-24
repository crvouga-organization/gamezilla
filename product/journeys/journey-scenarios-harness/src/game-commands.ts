import {
  openGameSessions,
  switchSpaceGame,
} from '@product/game-session-harness/game-navigation';
import { operateGameSession } from '@product/game-session-harness/game-session-controls';
import { makeGameSessionMove } from '@product/game-session-harness/game-session-moves';
import { gameSessionView } from '@product/game-session-harness/game-session-probe';
import { readGameSessionRefusal } from '@product/game-session-harness/game-session-screen';
import { attemptGameSession } from '@product/game-session-harness/game-session-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import {
  controlHere,
  deviceControlStatus,
} from '@product/spaces-harness/space-device-control-ui';
import { present } from '@platform/assert-shared/present';
import { begun, createBelief } from './belief';
import type { Device, Side } from './cast';
import { DEVICES } from './cast';
import type { JourneyCommand } from './commands';
import { defineChoice, is, perform } from './commands';
import { carryOut, Refusal } from './errands';
import type { GameFacts, SpaceFacts } from './journey-model';
import { mayBeBlocked, memberHere, visitorOf } from './journey-model';
import type { JourneyWorld } from './journey-world';
import { isDisturbed, isHosting, isOnline } from './journey-world';
import type { GameOperation, GameState } from './playable-games';
import {
  gameAfter,
  isCancelOffered,
  movesIn,
  PLAYABLE_GAMES,
  sideToMove,
  stageOf,
} from './playable-games';

function devicesAt(world: JourneyWorld, space: SpaceFacts): readonly Device[] {
  return DEVICES.filter(
    (device) =>
      world.model.devices[device].at === space &&
      memberHere(world.model, device) !== null &&
      isOnline(world, device)
  );
}

function isFinished(game: GameFacts | null): boolean {
  if (game === null) return true;
  const state = game.progress.known();
  return state !== null && stageOf(state) !== 'playing';
}

function tables(world: JourneyWorld): readonly {
  readonly host: Device;
  readonly guest: Device;
  readonly space: SpaceFacts;
}[] {
  return world.model.spaces
    .filter(
      ({ status, table }) =>
        is(status, 'open') && table.puzzles === null && isFinished(table.game)
    )
    .flatMap((space) => {
      const around = devicesAt(world, space).filter(
        (device) => !isDisturbed(world, device)
      );
      const host = around.find(
        (device) => memberHere(world.model, device) === space.host
      );
      if (host === undefined) return [];
      return around
        .filter((device) => {
          const member = memberHere(world.model, device);
          return (
            member !== null &&
            member !== space.host &&
            is(visitorOf(space, member), 'in') &&
            !mayBeBlocked(world.model, space.host, member)
          );
        })
        .map((guest) => ({ host, guest, space }));
    });
}

async function playTogether(
  s: ProductHarness,
  gameId: string,
  { host, guest }: { readonly host: Device; readonly guest: Device }
): Promise<void> {
  await perform(switchSpaceGame, s, host, gameId);
  await perform(operateGameSession, s, host, {
    operation: 'create',
    mode: 'vs-human',
  });
  await perform(openGameSessions, s, guest, gameId);
  await perform(operateGameSession, s, guest, {
    operation: 'claim',
    side: 'black',
  });
  for (const device of [host, guest])
    await perform(operateGameSession, s, device, { operation: 'ready' });
  await perform(operateGameSession, s, host, { operation: 'start' });
  const { current, error } = await gameSessionView(s, host);
  if (current?.status !== 'active')
    throw new Error(`the game did not start: ${error}`);
}

function startedGame(
  space: SpaceFacts,
  started: Omit<GameFacts, 'progress'>
): GameFacts {
  const game: GameFacts = {
    ...started,
    progress: createBelief<GameState, GameOperation>(
      'playing after 0',
      gameAfter(started.game.line.length)
    ),
  };
  space.table.game = game;
  return game;
}

export async function startGameOn(
  s: ProductHarness,
  world: JourneyWorld,
  started: {
    readonly host: Device;
    readonly guest: Device;
    readonly space: SpaceFacts;
    readonly gameIndex: number;
  }
): Promise<void> {
  const { host, guest, space } = started;
  const game = present(PLAYABLE_GAMES[started.gameIndex], 'a game to play');
  const { model } = world;
  await carryOut(s, {
    device: host,
    doing: `starting ${game.label}`,
    offered: true,
    effects: [],
    gesture: async () => {
      await perform(controlHere, s, guest);
      await perform(controlHere, s, host);
      await playTogether(s, game.id, { host, guest });
    },
    done: () => {
      startedGame(space, {
        game,
        seats: { first: host, second: guest },
        players: {
          first: present(memberHere(model, host), 'the first player'),
          second: present(memberHere(model, guest), 'the second player'),
        },
      });
    },
  });
}

const startGame = defineChoice<[Device, Device, number]>({
  name: 'startGame',
  weight: 20,
  leadsTo: ['makeMove', 'makeWrongMove', 'resign', 'cancelGame'],
  options: (world) =>
    tables(world).flatMap(({ host, guest }) =>
      PLAYABLE_GAMES.map((_game, index): [Device, Device, number] => [
        host,
        guest,
        index,
      ])
    ),
  act: async (s, world, ...[host, guest, gameIndex]) => {
    const table = tables(world).find(
      (one) => one.host === host && one.guest === guest
    );
    if (table !== undefined)
      await startGameOn(s, world, { ...table, gameIndex });
  },
});

type Seat = {
  readonly device: Device;
  readonly side: Side;
  readonly facts: GameFacts;
  readonly playing: readonly GameState[];
  readonly certain: boolean;
};

function seats(world: JourneyWorld): readonly Seat[] {
  return world.model.spaces.flatMap((space): readonly Seat[] => {
    const facts = space.table.game;
    if (facts === null) return [];
    const possible = facts.progress.possible();
    const playing = possible.filter((state) => stageOf(state) === 'playing');
    const around = devicesAt(world, space);
    const certain = possible.length === 1 && isHosting(world, space);
    return (['first', 'second'] as const)
      .map((side) => ({
        device: facts.seats[side],
        side,
        facts,
        playing,
        certain,
      }))
      .filter(({ device }) => playing.length > 0 && around.includes(device));
  });
}

function seatOf(world: JourneyWorld, device: Device): Seat | null {
  return seats(world).find((seat) => seat.device === device) ?? null;
}

function movesToMake({ side, playing }: Seat): number | null {
  const state = playing.find((one) => sideToMove(one) === side);
  return state === undefined ? null : movesIn(state);
}

async function chooseInGame(
  s: ProductHarness,
  device: Device,
  choice: () => Promise<void>
): Promise<void> {
  await perform(controlHere, s, device);
  if ((await deviceControlStatus(s, device)) === 'offline')
    throw new Refusal('the controls are paused');
  await choice();
  const refusal = await readGameSessionRefusal(s, device);
  if (refusal !== null && refusal !== '') throw new Refusal(refusal);
}

const makeMove = defineChoice<[Device]>({
  name: 'makeMove',
  weight: 16,
  options: (world) =>
    seats(world)
      .filter((seat) => movesToMake(seat) !== null)
      .map(({ device }): [Device] => [device]),
  act: async (s, world, device) => {
    const seat = seatOf(world, device);
    const ply = seat === null ? null : movesToMake(seat);
    if (seat === null || ply === null) return;
    const { facts, side, certain } = seat;
    const move = present(facts.game.line[ply], 'the next recorded move');
    await carryOut(s, {
      device,
      doing: `playing ${move} in ${facts.game.label}`,
      offered: certain,
      effects: [begun(facts.progress, { kind: 'move', by: side, ply })],
      gesture: () =>
        chooseInGame(s, device, () =>
          perform(makeGameSessionMove, s, device, facts.game.id, move)
        ),
    });
  },
});

async function expectRefusal(s: ProductHarness, device: Device): Promise<void> {
  const refusal = await readGameSessionRefusal(s, device);
  if (refusal === null || refusal === '')
    throw new Error('the move was not refused');
}

type WrongMoves = { readonly ply: number; readonly moves: readonly string[] };

function wrongMoves({ side, facts, playing }: Seat): WrongMoves {
  const [state, ...others] = playing;
  if (state === undefined || others.length > 0) return { ply: 0, moves: [] };
  const ply = movesIn(state);
  if (sideToMove(state) !== side) return { ply, moves: facts.game.line };
  return { ply, moves: ply === 0 ? facts.game.refusedOpenings : [] };
}

const makeWrongMove = defineChoice<[Device, number]>({
  name: 'makeWrongMove',
  weight: 12,
  options: (world) =>
    seats(world).flatMap((seat) =>
      wrongMoves(seat).moves.map((_move, index): [Device, number] => [
        seat.device,
        index,
      ])
    ),
  act: async (s, world, device, index) => {
    const seat = seatOf(world, device);
    if (seat === null) return;
    const { ply, moves } = wrongMoves(seat);
    const move = present(moves[index], 'a move that is not allowed');
    await carryOut(s, {
      device,
      doing: `trying ${move}, which is not allowed now`,
      offered: seat.certain,
      effects: [],
      gesture: async () => {
        await perform(controlHere, s, device);
        await perform(attemptGameSession, s, device, {
          operation: 'move',
          uci: move,
          ply,
        });
        await expectRefusal(s, device);
      },
    });
  },
});

const giveUp = (
  name: 'resign' | 'cancelGame',
  kind: 'resign' | 'cancel',
  weight: number
): JourneyCommand =>
  defineChoice<[Device]>({
    name,
    weight,
    options: (world) =>
      seats(world)
        .filter(
          ({ playing }) => kind === 'resign' || playing.some(isCancelOffered)
        )
        .map(({ device }): [Device] => [device]),
    act: async (s, world, device) => {
      const seat = seatOf(world, device);
      if (seat === null) return;
      const { facts, side, certain } = seat;
      await carryOut(s, {
        device,
        doing: `choosing to ${kind} ${facts.game.label}`,
        offered: certain,
        effects: [begun(facts.progress, { kind, by: side })],
        gesture: () =>
          chooseInGame(s, device, () =>
            perform(attemptGameSession, s, device, { operation: kind })
          ),
      });
    },
  });

export const GAME_COMMANDS = [
  startGame,
  makeMove,
  makeWrongMove,
  giveUp('resign', 'resign', 10),
  giveUp('cancelGame', 'cancel', 10),
];
