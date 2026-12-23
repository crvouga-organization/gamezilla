import { GameSessionsAttr } from '@libs/game-session-shared-ts/game-session-state';
import {
  RequestSimulationSnapshot,
  SimulationStateChanged,
  SubmitSimulationInput,
} from '@libs/game-simulation-shared-ts/simulation-messages';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { defineAction } from '@pkgs/harness-root-shared-ts/define-action';
import type { NetworkSurface } from './live-network-system';
import { decode, type RaceState } from './network-race';
import { simulationDeviceRoom } from './simulation-device-room';

export type Delivery = NetworkSurface & {
  readonly samples: {
    backlog?: ReturnType<typeof monitorTraffic> & { readonly base: number };
    prior?: RaceState;
    epochAdvanced?: boolean;
    resumedControls?: boolean;
    readonly replies: { snapshots: number; private: boolean }[];
    pending?: number;
  };
};

type RaceInput = {
  readonly epoch: string;
  readonly side: string;
  readonly sequence: number;
  readonly tick: number;
  readonly value: number;
};

export function submitRaceInput(
  { kit }: Pick<NetworkSurface, 'kit'>,
  identity: string,
  { side, ...input }: RaceInput
) {
  const room = present(kit.clients.get(identity)?.room(), 'a joined room');
  return simulationDeviceRoom(room, identity).live.send(
    SubmitSimulationInput({ version: 1, playerId: side, ...input })
  );
}

const FAULTS = {
  latencyMeanMs: 30,
  latencyJitterMs: 20,
  dropProbability: 0.1,
  duplicateProbability: 0.6,
  reorderProbability: 1,
};

function monitorTraffic(s: NetworkSurface) {
  const encoder = new TextEncoder();
  const load = { snapshots: 0, bytes: 0, peakInFlight: 0 };
  for (const client of s.kit.clients.values()) {
    const room = present(client.room(), 'connected client');
    const stop = room.live.watch((message) => {
      if (SimulationStateChanged.is(message)) load.snapshots++;
      load.bytes += encoder.encode(JSON.stringify(message)).byteLength;
    });
    s.session.onDispose(stop);
  }
  return load;
}

function refusedInput(
  s: NetworkSurface,
  identity: 'eve' | 'alice',
  previousEpoch?: string
) {
  const { epoch, tick } = present(
    s.snapshots.get(identity),
    'received snapshot'
  );
  const sent = submitRaceInput(s, identity, {
    epoch: previousEpoch ?? epoch,
    tick: tick + 1,
    side: 'white',
    sequence: 9999,
    value: 99,
  });
  present(sent, 'a submitted challenge');
  return epoch;
}

function sendControls(s: NetworkSurface, base: number, offset: number) {
  const white = present(s.connections.get('alice'), 'white player');
  const black = present(s.connections.get('bob'), 'black player');
  const sentWhite = white.replica.control('white', base + offset);
  const sentBlack = black.replica.control('black', base + 3 + offset);
  return sentWhite && sentBlack;
}

export function raceControls(s: NetworkSurface, base: number, offset = 0) {
  assert.ok(sendControls(s, base, offset), 'both players sent controls');
}

export const playThroughPartition = defineAction({
  name: 'playThroughPartition',
  pool: false,
  act: async (s: Delivery, base: number) => {
    const load = monitorTraffic(s);
    refusedInput(s, 'eve');
    await s.kit.drain();
    const effects = [
      s.kit.net('eve').set({ toClient: 'hold' }),
      s.kit.net('alice').set(FAULTS),
      s.kit.net('bob').set(FAULTS),
    ];
    try {
      for (let frame = 0; frame < 24; frame++) {
        raceControls(s, base, frame % 2);
        await s.kit.scheduler.runFor(50);
        load.peakInFlight = Math.max(
          load.peakInFlight,
          s.session.network.inFlight()
        );
      }
    } finally {
      for (const effect of effects) effect.restore();
    }
    await s.kit.runFor(150);
    raceControls(s, base, 2);
    await s.kit.runFor(300);
    await s.kit.server.setAvailability(false);
    await s.kit.runFor(100);
    s.samples.backlog = { base, ...load };
  },
});

export const restartRace = defineAction({
  name: 'restartRace',
  pool: false,
  act: async (s: Delivery) => {
    raceControls(s, 0, 1);
    await s.kit.runFor(450);
    const oldEpoch = present(
      s.snapshots.get('alice'),
      'pre-crash snapshot'
    ).epoch;
    await s.kit.serverCrash();
    const stored = await s.kit.serverSnapshot();
    const before = present(
      GameSessionsAttr.from(stored).current,
      'stored game'
    );
    const prior = present(decode(before.fen), 'stored race');
    s.samples.prior = prior;
    await s.kit.serverRestart();
    await s.kit.server.setAvailability(true);
    await s.kit.runFor(100);
    s.samples.epochAdvanced = refusedInput(s, 'alice', oldEpoch) !== oldEpoch;
    s.samples.resumedControls = sendControls(s, 6, 1);
    await s.kit.runFor(350);
    await s.kit.server.setAvailability(false);
    await s.kit.runFor(100);
  },
});

export const retrySnapshots = defineAction({
  name: 'retrySnapshots',
  pool: false,
  act: async (s: Delivery, count: number) => {
    const load = monitorTraffic(s);
    const room = present(s.kit.clients.get('eve')?.room(), 'spectator');
    const prior = s.snapshots.get('alice');
    for (let attempt = 1; attempt <= count; attempt++) {
      room.live.send(RequestSimulationSnapshot({ version: 1 }));
      await s.kit.drain();
      s.samples.replies.push({
        snapshots: load.snapshots,
        private: s.snapshots.get('alice') === prior,
      });
    }

    s.samples.pending = s.session.network.inFlight();
  },
});
