import { present } from '@platform/assert-shared/present';
import { newCommandId } from '@platform/room-shared/ids';
import type {
  RoomCommandPayload,
  RoomState,
} from '@platform/room-shared/types';
import {
  parseServerToClientWire,
  ROOM_WIRE_KIND,
  WIRE_VERSION,
} from '@platform/room-shared/wire';
import { puzzleLineLayout } from '@platform/turn-game-shared/game-puzzle-feed';
import { multiplayerDeviceControl } from '@product/game-matchmaking-harness/multiplayer-device-control';
import { reopenSpaceLink } from '@product/spaces-harness/space-actions';
import { controlHere } from '@product/spaces-harness/space-device-control-ui';
import { readSpaceLink } from '@product/spaces-harness/spaces-ui-reads';
import { SpaceDeviceCommand } from '@product/spaces-shared/space-device-control';
import {
  partition,
  restoreActorConnection,
} from '@product/test-world-harness/actions';
import {
  pollUntil,
  scenarioAction,
} from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { accountIdOf } from '@product/test-world-harness/identity';
import type { PuzzleFinishName } from '@product/test-world-harness/parameter-types';
import { focusActor } from '@product/test-world-harness/shell-actions';
import { turnHarnessGameOf } from './harness-game-of';
import { sleepUntilNextUtcDay } from './puzzle-allowance';
import { puzzleClosingTransport } from './puzzle-closing-transport';
import {
  knownPuzzle,
  playWrongMoveHere,
  solveKnownPuzzle,
  winKnownPuzzleAnotherWay,
  wrongMoveAt,
} from './puzzle-moves';
import { readPuzzleOnBoard, readPuzzleProbe } from './puzzle-probe';
import {
  closePuzzleApp,
  readLocalPuzzleResult,
  readRecordedPuzzleResult,
} from './puzzle-result-recovery';
import { letRoomCatchUp } from './puzzle-room-probe';
import {
  moveOnToNextPuzzle,
  retryGamePuzzle,
  showPuzzleSolution,
  skipGamePuzzle,
  takePuzzleHint,
  waitSolverMayMove,
} from './puzzle-screen';
import {
  puzzleSessionCommand,
  readPuzzleSession,
} from './puzzle-session-probe';
import { steppedIndices } from './stepped-indices';

const WAIT_MS = 15_000;
const SETTLE_MS = 20_000;
const COUNTED_MS = 30_000;

export const finishGamePuzzleBy = scenarioAction({
  name: 'finishGamePuzzleBy',
  act: async (s, actorId: string, gameId: string, finish: PuzzleFinishName) => {
    if (finish === 'hintThenSolve')
      await Promise.resolve(takePuzzleHint.act(s, actorId));
    if (finish === 'wrongRetrySolve') {
      await Promise.resolve(playWrongMoveHere.act(s, actorId, gameId));
      await Promise.resolve(retryGamePuzzle.act(s, actorId));
      await waitSolverMayMove(s, actorId);
    }
    if (finish === 'showSolution')
      await Promise.resolve(showPuzzleSolution.act(s, actorId));
    else if (finish === 'skip')
      await Promise.resolve(skipGamePuzzle.act(s, actorId));
    else await Promise.resolve(solveKnownPuzzle.act(s, actorId, gameId));
  },
});

function finishCommands(
  s: ProductHarness,
  on: {
    readonly gameId: string;
    readonly puzzleId: string;
    readonly state: RoomState;
  },
  finish: PuzzleFinishName
): RoomCommandPayload[] {
  const { gameId, puzzleId, state } = on;
  if (finish === 'skip') return [puzzleSessionCommand({ kind: 'skip' })];
  if (finish === 'showSolution')
    return [puzzleSessionCommand({ kind: 'show-line' })];
  const game = turnHarnessGameOf(s, gameId);
  const fixture = knownPuzzle(game, puzzleId);
  const puzzles = game.shared.turnGame.capabilities.puzzles;
  if (puzzles === undefined) throw new Error(`${game.label} offers no puzzles`);
  const layout = puzzleLineLayout(puzzles);
  const { line, solveIdx } = readPuzzleSession(state);
  const commands: RoomCommandPayload[] = [];
  if (finish === 'hintThenSolve')
    commands.push(puzzleSessionCommand({ kind: 'hint' }));
  if (finish === 'wrongRetrySolve')
    commands.push(
      puzzleSessionCommand({
        kind: 'move',
        action: wrongMoveAt(game, fixture, solveIdx),
      }),
      puzzleSessionCommand({ kind: 'retry' })
    );
  for (const index of steppedIndices(
    solveIdx,
    line.length,
    layout.solverStep
  )) {
    const action = line[index];
    if (action === undefined)
      throw new Error(`${puzzleId} has no move ${index}`);
    commands.push(puzzleSessionCommand({ kind: 'move', action }));
  }
  return commands;
}

async function deliver(
  s: ProductHarness,
  line: {
    readonly send: (wire: unknown) => void;
    readonly frames: readonly unknown[];
    readonly control: { readonly clientId: string; readonly token: string };
  },
  payload: RoomCommandPayload
): Promise<void> {
  const { send, frames, control } = line;
  const id = newCommandId(s.harness.server.createId);
  send({
    v: WIRE_VERSION,
    kind: ROOM_WIRE_KIND.command,
    id,
    ts: s.harness.clock.now(),
    payload: SpaceDeviceCommand({ ...control, command: payload }),
  });
  await pollUntil(
    s,
    () => {
      for (const raw of frames) {
        const frame = parseServerToClientWire(raw);
        if (frame?.kind === ROOM_WIRE_KIND.rejected && frame.commandId === id)
          throw new Error(
            `Puzzle finish rejected: ${JSON.stringify(frame.error)}`
          );
        if (frame?.kind === ROOM_WIRE_KIND.committed && frame.commandId === id)
          return Promise.resolve(true);
      }
      return Promise.resolve(null);
    },
    {
      maxMs: WAIT_MS,
      stepMs: 100,
      description: 'the finish committed after the app closed',
    }
  );
}

export const finishGamePuzzleAsAppCloses = scenarioAction({
  name: 'finishGamePuzzleAsAppCloses',
  act: async (s, actor: string, gameId: string, finish: PuzzleFinishName) => {
    const link = await readSpaceLink(s, actor);
    const spaceId = link?.slice('/space/'.length);
    const identity = await accountIdOf(s, actor);
    const puzzleId = await readPuzzleOnBoard(s, actor);
    if (!spaceId || !identity || puzzleId === null)
      throw new Error(`${actor} has no account, space or puzzle`);
    await letRoomCatchUp(s, actor, spaceId);
    const state = await s.harness.roomNode.services.read(`space:${spaceId}`);
    const commands = finishCommands(s, { gameId, puzzleId, state }, finish);
    const frames: unknown[] = [];
    const deviceControl = await multiplayerDeviceControl(s, actor, spaceId);
    const control = present(deviceControl, `${actor} controlling device`);
    const transport = await puzzleClosingTransport(s, actor, spaceId, {
      identity,
      clientId: control.clientId,
    });
    const unsubscribe = transport.subscribe((raw) => {
      frames.push(typeof raw === 'string' ? JSON.parse(raw) : raw);
    });
    try {
      await transport.connect();
      await pollUntil(s, () => Promise.resolve(transport.isConnected || null), {
        maxMs: WAIT_MS,
        description: 'the puzzle finish connection to open before closing',
      });
      await Promise.resolve(closePuzzleApp.act(s, actor));
      for (const payload of commands)
        await deliver(
          s,
          { send: (wire) => transport.sendJson(wire), frames, control },
          payload
        );
    } finally {
      unsubscribe();
      transport.destroy();
    }
  },
});

async function copiesApart(
  s: ProductHarness,
  actor: string,
  other: string
): Promise<string> {
  await Promise.resolve(focusActor.act(s, actor));
  const link = await readSpaceLink(s, actor);
  const puzzle = await readPuzzleOnBoard(s, actor);
  if (link === null || puzzle === null)
    throw new Error(`${actor} has no puzzle in a space`);
  await Promise.resolve(reopenSpaceLink.act(s, other, link));
  await Promise.resolve(partition.act(s, actor));
  await Promise.resolve(controlHere.act(s, other));
  await pollUntil(
    s,
    async () =>
      (await readPuzzleOnBoard(s, other)) === puzzle &&
      (await readPuzzleProbe(s, other))?.interactive === true
        ? true
        : null,
    {
      maxMs: SETTLE_MS,
      description: 'the other device has the same playable puzzle',
    }
  );
  await Promise.resolve(partition.act(s, other));
  return puzzle;
}

export const finishGamePuzzleOnTwoDevices = scenarioAction({
  name: 'finishGamePuzzleOnTwoDevices',
  act: async (
    s,
    args: {
      readonly actor: string;
      readonly other: string;
      readonly gameId: string;
      readonly first: PuzzleFinishName;
      readonly second: PuzzleFinishName;
      readonly reconnectOther: boolean;
    }
  ) => {
    const { actor, other, gameId } = args;
    const puzzle = await copiesApart(s, actor, other);
    await Promise.resolve(focusActor.act(s, actor));
    await Promise.resolve(finishGamePuzzleBy.act(s, actor, gameId, args.first));
    await Promise.resolve(focusActor.act(s, other));
    await Promise.resolve(
      finishGamePuzzleBy.act(s, other, gameId, args.second)
    );
    await Promise.resolve(restoreActorConnection.act(s, actor));
    await pollUntil(
      s,
      async () =>
        (await readRecordedPuzzleResult(s, actor, puzzle)) !== 'Unfinished'
          ? true
          : null,
      { maxMs: COUNTED_MS, description: "the first device's result counted" }
    );
    if (!args.reconnectOther) return;
    await Promise.resolve(restoreActorConnection.act(s, other));
    const first = await readRecordedPuzzleResult(s, actor, puzzle);
    await Promise.resolve(focusActor.act(s, other));
    await pollUntil(
      s,
      async () =>
        (await readLocalPuzzleResult(s, other, puzzle)) === first ? true : null,
      {
        maxMs: COUNTED_MS,
        description: 'the returning device received the first result',
      }
    );
  },
});

export const winGamePuzzleApartBothWays = scenarioAction({
  name: 'winGamePuzzleApartBothWays',
  act: async (s, actor: string, other: string, gameId: string) => {
    await copiesApart(s, actor, other);
    await Promise.resolve(focusActor.act(s, actor));
    await Promise.resolve(winKnownPuzzleAnotherWay.act(s, actor, gameId));
    await pollUntil(
      s,
      async () =>
        (await readPuzzleProbe(s, actor))?.status === 'solved' ? true : null,
      { maxMs: WAIT_MS, description: 'the puzzle won another way' }
    );
    await Promise.resolve(focusActor.act(s, other));
    await Promise.resolve(solveKnownPuzzle.act(s, other, gameId));
  },
});

export const solveGamePuzzlesDaily = scenarioAction({
  name: 'solveGamePuzzlesDaily',
  act: async (
    s,
    actorId: string,
    gameId: string,
    { perDay, days }: { readonly perDay: number; readonly days: number }
  ) => {
    for (let day = 0; day < days; day += 1) {
      if (day > 0) await Promise.resolve(sleepUntilNextUtcDay.act(s));
      for (let solved = 0; solved < perDay; solved += 1) {
        if (day > 0 || solved > 0)
          await Promise.resolve(moveOnToNextPuzzle.act(s, actorId));
        await Promise.resolve(solveKnownPuzzle.act(s, actorId, gameId));
      }
    }
  },
});

export const PUZZLE_FINISH_ACTIONS = [
  finishGamePuzzleBy,
  finishGamePuzzleAsAppCloses,
  finishGamePuzzleOnTwoDevices,
  winGamePuzzleApartBothWays,
  solveGamePuzzlesDaily,
];
