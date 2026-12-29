import { present } from '@platform/assert-shared/present';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { ClientTransport } from '@platform/room-shared/transport';
import {
  isClientCommandId,
  parseServerToClientWire,
  ROOM_WIRE_KIND,
  WIRE_VERSION,
} from '@platform/room-shared/wire';
import { DEVICE_ID_KEY } from '@product/auth-shared/auth-storage-keys';
import { multiplayerDeviceControl } from '@product/game-matchmaking-harness/multiplayer-device-control';
import { hostedSpaceId } from '@product/game-matchmaking-harness/multiplayer-spaces';
import type { GameSessionChoice } from '@product/game-session-shared/game-session-choice';
import {
  ChangeGameSession,
  gameSessionChangeAnswer,
} from '@product/game-session-shared/game-session-commands';
import {
  GameSessionsAttr,
  gameSessionAwaitingSetup,
} from '@product/game-session-shared/game-session-state';
import { SpaceDeviceCommand } from '@product/spaces-shared/space-device-control';
import type { HarnessRoomNode } from '@product/test-world-harness/composition';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { harnessRoomGateway } from '@product/test-world-harness/room-gateway';
import { readGameSessionIdentity } from './game-session-identity';
import { readGameSessionProbe } from './game-session-probe';

export type PrivateSetupCheckpoint = {
  readonly topic: string;
  readonly at: number;
  readonly room: NonNullable<ReturnType<HarnessRoomNode['exportTopic']>>;
  readonly gameId: string;
  readonly revision: number;
  readonly creator: string;
  readonly people: readonly {
    readonly actor: string;
    readonly identity: string;
    readonly installId: string;
    readonly control: { readonly clientId: string; readonly token: string };
  }[];
};

export async function privateSetupCheckpoint(
  s: ProductHarness,
  creator: string,
  people: readonly string[]
): Promise<PrivateSetupCheckpoint> {
  await s.session.waitForIdle();
  const spaceId = await hostedSpaceId(s, creator);
  const game = (await readGameSessionProbe(s, creator))?.current;
  if (spaceId === null || game == null)
    throw new Error('A paired setup needs an existing game session');
  if (game.status !== 'configuring' || (game.setupReady ?? []).length > 0)
    throw new Error('The paired checkpoint must precede every private choice');
  const topic = `space:${spaceId}`;
  const room = s.harness.roomNode.exportTopic(topic);
  if (room === null)
    throw new Error('The paired room has no committed history');
  const identities = [];
  for (const actor of people) {
    const env = await s.harness.client(actor);
    const installId = env.secureStorage.getValue(DEVICE_ID_KEY);
    if (installId === null) throw new Error(`${actor} has no install identity`);
    const deviceControl = await multiplayerDeviceControl(s, actor, spaceId);
    identities.push({
      actor,
      identity: await readGameSessionIdentity(s, actor),
      installId,
      control: present(deviceControl, `${actor} has no controlling device`),
    });
  }
  return {
    topic,
    at: s.harness.clock.now(),
    room: structuredClone(room),
    gameId: game.id,
    revision: game.revision,
    creator,
    people: identities,
  };
}

type Peer = {
  readonly actor: string;
  readonly control: { readonly clientId: string; readonly token: string };
  readonly transport: ClientTransport;
  readonly frames: unknown[];
};

function forkRoom(s: ProductHarness, checkpoint: PrivateSetupCheckpoint) {
  const factory = s.harness.composition.roomNode;
  if (factory === undefined)
    throw new Error('The composition has no room host');
  const { clock, timers } = createHarnessClock({ startMs: checkpoint.at });
  let nextId = 0;
  const createId = () => `paired-connection-${String(nextId++)}`;
  const random = () => 0.5;
  const node: HarnessRoomNode = factory(
    { clock, timers, createId, random, seed: 1n },
    {
      roomGrants: (args) =>
        harnessRoomGateway({
          composition: s.harness.composition,
          serverSql: s.harness.serverSql,
          clock,
          rooms: node.services,
        }).roomGrants(args),
    }
  );
  return { node, clock, timers, createId, random };
}

async function openPeers(
  fork: ReturnType<typeof forkRoom>,
  checkpoint: PrivateSetupCheckpoint
): Promise<Peer[]> {
  const peers: Peer[] = [];
  for (const person of checkpoint.people) {
    const transport = fork.node.createTransport({
      topic: checkpoint.topic,
      module: 'space',
      identity: person.identity,
      installId: person.installId,
      clientId: person.control.clientId,
      apiUrl: '',
      clock: fork.clock,
      timers: fork.timers,
      random: fork.random,
      getSessionToken: () => null,
    });
    const frames: unknown[] = [];
    transport.subscribe((frame) => frames.push(structuredClone(frame)));
    peers.push({
      actor: person.actor,
      control: person.control,
      transport,
      frames,
    });
    await transport.connect();
  }
  await fork.node.services.read(checkpoint.topic);
  return peers;
}

async function awaitFrame(
  node: HarnessRoomNode,
  topic: string,
  frames: readonly unknown[],
  accepted: (frame: unknown) => boolean
): Promise<void> {
  for (let turn = 0; turn < 1_000; turn += 1) {
    if (frames.some(accepted)) return;
    await node.services.read(topic);
  }
  throw new Error('The paired room did not acknowledge its operation');
}

async function choose(
  node: HarnessRoomNode,
  checkpoint: PrivateSetupCheckpoint,
  peer: Peer,
  command: { readonly id: string; readonly choice: GameSessionChoice }
): Promise<void> {
  const { id, choice } = command;
  if (!isClientCommandId(id))
    throw new Error(`The room silently drops the command id ${id}`);
  peer.transport.sendJson({
    v: WIRE_VERSION,
    kind: ROOM_WIRE_KIND.command,
    id,
    ts: checkpoint.at,
    payload: SpaceDeviceCommand({
      ...peer.control,
      command: ChangeGameSession(choice),
    }),
  });
  await awaitFrame(node, checkpoint.topic, peer.frames, (raw) => {
    const frame = parseServerToClientWire(raw);
    if (frame?.kind === ROOM_WIRE_KIND.rejected && frame.commandId === id)
      throw new Error(
        `The paired ${id} was refused: ${JSON.stringify(frame.error)}`
      );
    return frame?.kind === ROOM_WIRE_KIND.committed && frame.commandId === id;
  });
  const receipt = peer.frames.flatMap((raw) => {
    const frame = parseServerToClientWire(raw);
    return frame?.kind === ROOM_WIRE_KIND.committed && frame.commandId === id
      ? frame.entries.flatMap((entry) => {
          const answer = gameSessionChangeAnswer(entry.event);
          return answer === null ? [] : [answer];
        })
      : [];
  })[0];
  if (receipt === undefined || receipt.reason !== '')
    throw new Error(`The paired ${id} did not make its requested game choice`);
}

async function observerWire(
  node: HarnessRoomNode,
  topic: string,
  peers: readonly Peer[],
  observers: readonly string[]
): Promise<string> {
  const observed = [];
  for (const actor of observers) {
    const peer = peers.find((person) => person.actor === actor);
    if (peer === undefined) throw new Error(`No paired observer ${actor}`);
    peer.transport.sendJson({
      v: WIRE_VERSION,
      kind: ROOM_WIRE_KIND.sync,
      fromSeq: 0,
    });
    await awaitFrame(
      node,
      topic,
      peer.frames,
      (frame) => parseServerToClientWire(frame)?.kind === ROOM_WIRE_KIND.welcome
    );
    observed.push({ actor, frames: structuredClone(peer.frames) });
  }
  return JSON.stringify(observed);
}

function peerFor(peers: readonly Peer[], actor: string): Peer {
  const peer = peers.find((person) => person.actor === actor);
  if (peer === undefined) throw new Error(`No paired connection for ${actor}`);
  return peer;
}

async function startCheckpointSetups(
  node: HarnessRoomNode,
  checkpoint: PrivateSetupCheckpoint,
  peers: readonly Peer[],
  setups: Readonly<Record<string, string>>
): Promise<void> {
  const reference = {
    gameId: checkpoint.gameId,
    revision: checkpoint.revision,
  };
  for (const actor of Object.keys(setups))
    await choose(node, checkpoint, peerFor(peers, actor), {
      id: `ready-${actor}`,
      choice: { ...reference, operation: 'ready' },
    });
  await choose(node, checkpoint, peerFor(peers, checkpoint.creator), {
    id: 'start',
    choice: { ...reference, operation: 'start' },
  });
  for (const [actor, setup] of Object.entries(setups))
    await choose(node, checkpoint, peerFor(peers, actor), {
      id: `setup-${actor}`,
      choice: { ...reference, operation: 'setup', setup },
    });
}

export async function privateSetupWireFromCheckpoint(
  s: ProductHarness,
  checkpoint: PrivateSetupCheckpoint,
  input: {
    readonly setups: Readonly<Record<string, string>>;
    readonly observers: readonly string[];
  }
): Promise<string> {
  const fork = forkRoom(s, checkpoint);
  const peers: Peer[] = [];
  try {
    await fork.node.replaceTopic(checkpoint.topic, {
      liveState: structuredClone(checkpoint.room.liveState ?? null),
      entries: structuredClone(checkpoint.room.entries),
      dedup: structuredClone(checkpoint.room.dedup ?? {}),
    });
    peers.push(...(await openPeers(fork, checkpoint)));
    await startCheckpointSetups(fork.node, checkpoint, peers, input.setups);
    const active = GameSessionsAttr.from(
      await fork.node.services.read(checkpoint.topic)
    ).current;
    if (active?.status !== 'active' || gameSessionAwaitingSetup(active))
      throw new Error('The paired private choices did not begin play');
    return await observerWire(
      fork.node,
      checkpoint.topic,
      peers,
      input.observers
    );
  } finally {
    for (const peer of peers) peer.transport.destroy();
    await fork.node.services.read(checkpoint.topic);
    fork.node.dispose();
  }
}
