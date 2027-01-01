import { present } from '@platform/assert-shared/present';
import { hostLimit } from '@platform/gherkin-shared/failure';
import {
  DEVICE_ID_KEY,
  SESSION_TOKEN_KEY,
} from '@product/auth-shared/auth-storage-keys';
import { multiplayerDeviceControl } from '@product/game-matchmaking-harness/multiplayer-device-control';
import { ChangeGameSession } from '@product/game-session-shared/game-session-commands';
import type { GameSession } from '@product/game-session-shared/game-session-state';
import { GameSessionsAttr } from '@product/game-session-shared/game-session-state';
import {
  openRoomCommandProbe,
  type RoomAnswer,
  type RoomCommandProbe,
} from '@product/spaces-harness/room-command-probe';
import { SpaceDeviceCommand } from '@product/spaces-shared/space-device-control';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import {
  type ProductHarness,
  productExtra,
} from '@product/test-world-harness/harness';
import {
  bringToFront,
  partitioned,
} from '@product/test-world-harness/observations';
import { openGameHistory } from './game-history-actions';
import { readGameSessionProbe } from './game-session-probe';
import { splitCommittedProposal } from './played-rules';
import { awaitDeviceDroppedByProbe } from './probe-dropped-device';

const SHOWN = 'game-history-review-move';

export const openGameHistoryRecord = scenarioAction({
  name: 'openGameHistoryRecord',
  act: async (s, actor: string) => {
    const ui = await actorUi(s, actor);
    await bringToFront(s, actor);
    if (await ui.get(SHOWN).isVisible()) return;
    await ui.get('game-history-record').tap();
    await s.session.waitForIdle();
  },
});

export async function gameHistoryReviewPosition(
  s: ProductHarness,
  actor: string
): Promise<string | null> {
  const ui = await actorUi(s, actor);
  await bringToFront(s, actor);
  const shown = ui.get(SHOWN);
  return (await shown.isVisible())
    ? await shown.attribute('data-shown-position')
    : null;
}

function historyChoices(
  game: GameSession,
  proposal: string
): readonly {
  readonly side: GameSession['turn'];
  readonly payload: ReturnType<typeof ChangeGameSession>;
}[] {
  const reference = {
    ply: game.moves.length,
    gameId: game.id,
    revision: game.revision,
  };
  const commitments = splitCommittedProposal(proposal);
  if (commitments === null)
    return [
      {
        side: game.turn,
        payload: ChangeGameSession({
          operation: 'move',
          uci: proposal,
          ...reference,
        }),
      },
    ];
  if (commitments.length !== game.awaiting.length)
    throw new Error('history commits for every committing side');
  return game.awaiting.map((side, index) => ({
    side,
    payload: ChangeGameSession({
      operation: 'commit',
      commitment: present(commitments[index], 'commitments[index]'),
      ...reference,
    }),
  }));
}

function refuseHistory(uci: string, answer: RoomAnswer): void {
  if (answer.kind === 'rejected')
    throw new Error(
      `historical move ${uci} refused: ${'reason' in answer.error ? answer.error.reason : answer.error.type}`
    );
}

type HistoryArgs = {
  readonly spaceId: string;
  readonly white: string;
  readonly black: string;
  readonly red?: string;
  readonly blue?: string;
  readonly moves: readonly string[];
};

type SeatDevice = {
  readonly actorName: string;
  readonly env: Awaited<ReturnType<ProductHarness['harness']['client']>>;
};
type SeatProbeOf = (
  side: GameSession['turn'],
  person: string
) => Promise<RoomCommandProbe>;

async function seatDevices(
  s: ProductHarness,
  args: HistoryArgs
): Promise<ReadonlyMap<string, SeatDevice>> {
  const devices = new Map<string, SeatDevice>();
  for (const side of ['white', 'black', 'red', 'blue'] as const) {
    const actorName = args[side];
    if (actorName !== undefined) {
      devices.set(side, {
        actorName,
        env: await s.harness.client(actorName),
      });
    }
  }
  return devices;
}

async function seatCredentials(
  s: ProductHarness,
  seat: SeatDevice
): Promise<{
  readonly installId: string | null;
  readonly sessionToken: string | null;
}> {
  const actor = s.actors.get(seat.actorName);
  const installId =
    (actor !== undefined ? await actor.deviceId() : null) ??
    seat.env.secureStorage.getValue(DEVICE_ID_KEY);
  const sessionToken =
    (actor !== undefined ? await actor.sessionToken() : null) ??
    seat.env.secureStorage.getValue(SESSION_TOKEN_KEY);
  return { installId, sessionToken };
}

function seatProbes(
  s: ProductHarness,
  spaceId: string,
  devices: ReadonlyMap<string, SeatDevice>
) {
  const probes = new Map<string, RoomCommandProbe>();
  const probeOf: SeatProbeOf = async (side, person) => {
    const known = probes.get(side);
    if (known !== undefined) return known;
    const seat = devices.get(side);
    if (seat === undefined)
      throw new Error('history has no device for the seat');
    const { installId, sessionToken } = await seatCredentials(s, seat);
    if (installId === null)
      throw new Error('history has no device for the seat');
    const deviceControl = await multiplayerDeviceControl(
      s,
      seat.actorName,
      spaceId
    );
    const control = present(deviceControl, 'history device control');
    const probe = await openRoomCommandProbe(s.harness.roomNode, {
      spaceId,
      identity: person,
      installId,
      sessionToken,
      clientId: control.clientId,
      clock: seat.env.clock,
      timers: seat.env.timers,
    });
    if (probe === null) throw new Error('history seat is not in the space');
    const controlled: RoomCommandProbe = {
      send: (command) =>
        probe.send({
          ...command,
          payload: SpaceDeviceCommand({ ...control, command: command.payload }),
        }),
      close: probe.close,
    };
    probes.set(side, controlled);
    return controlled;
  };
  const close = () => {
    for (const probe of probes.values()) probe.close();
  };
  return { probeOf, close };
}

type HistorySeats = {
  readonly devices: ReadonlyMap<string, SeatDevice>;
  readonly probeOf: SeatProbeOf;
};

async function sendHistoryMove(
  s: ProductHarness,
  spaceId: string,
  uci: string,
  seats: HistorySeats
): Promise<void> {
  const { devices, probeOf } = seats;
  const state = s.harness.roomNode.inspect(`space:${spaceId}`)?.committedState;
  if (state === undefined) throw new Error('history has no room');
  const game = GameSessionsAttr.from(state).current;
  if (game === null || game.status !== 'active')
    throw new Error('history needs an active game');
  for (const choice of historyChoices(game, uci)) {
    if (game[choice.side].kind !== 'person')
      throw new Error('history needs a person on every seat');
    const probe = await probeOf(choice.side, game[choice.side].person);
    refuseHistory(
      uci,
      await probe.send({
        payload: choice.payload,
        commandId: present(
          devices.get(choice.side),
          'devices.get(choice.side)'
        ).env.createId(),
        nowMs: s.harness.clock.now(),
      })
    );
  }
}

function roomGame(s: ProductHarness, spaceId: string): GameSession {
  const state = s.harness.roomNode.inspect(`space:${spaceId}`)?.committedState;
  if (state === undefined) throw new Error('history has no room');
  const game = GameSessionsAttr.from(state).current;
  if (game === null) throw new Error('history needs a game');
  return game;
}

async function showsGame(
  s: ProductHarness,
  actor: string,
  game: GameSession
): Promise<boolean> {
  const probe = await readGameSessionProbe(s, actor);
  if (probe === null) return true;
  return probe.connected && probe.current?.moves.length === game.moves.length;
}

async function awaitSeatDevices(
  s: ProductHarness,
  spaceId: string,
  devices: ReadonlyMap<string, SeatDevice>
): Promise<void> {
  const game = roomGame(s, spaceId);
  for (const { actorName } of devices.values()) {
    if (partitioned(s).some((pair) => pair.split('|').includes(actorName)))
      continue;
    await awaitDeviceDroppedByProbe(
      s,
      () => showsGame(s, actorName, game),
      `${actorName} to reconnect after the history`
    );
  }
}

export const playGameSessionHistory = scenarioAction({
  name: 'playGameSessionHistory',
  act: async (s, args: HistoryArgs) => {
    if (productExtra(s).http.kind === 'stack')
      throw hostLimit(
        "this host cannot send a history's moves to the stack room"
      );
    const devices = await seatDevices(s, args);
    const probes = seatProbes(s, args.spaceId, devices);
    try {
      for (const uci of args.moves)
        await sendHistoryMove(s, args.spaceId, uci, {
          devices,
          probeOf: probes.probeOf,
        });
    } finally {
      probes.close();
    }
    await s.session.advanceTime(0);
    await awaitSeatDevices(s, args.spaceId, devices);
  },
});

export const reviewLatestGameSession = scenarioAction({
  name: 'reviewLatestGameSession',
  act: async (s, actor: string) => {
    await Promise.resolve(openGameHistory.act(s, actor));
    await Promise.resolve(openGameHistoryRecord.act(s, actor));
  },
});
