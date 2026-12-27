import type { Observation } from '@platform/deterministic-scenario-shared/features';
import type { ScenarioStep } from '@platform/deterministic-scenario-shared/scenario';
import type { ScenarioProbe } from '@platform/deterministic-scenario-shared/system-definition';
import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import type {
  FaultSpec,
  ScenarioTarget,
} from '@platform/deterministic-scenario-shared/target';
import {
  breakRule,
  keptContracts,
} from '@platform/storage-scenarios-harness/kept-contracts';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import { defineRuntime } from '@platform/test-runtime-shared/define-runtime';
import { defineSystem } from '@platform/test-runtime-shared/define-system';
import { gen } from '@platform/test-runtime-shared/fast-check';
import type { FaultSites } from '@platform/test-runtime-shared/fault-sites';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';
import fc from 'fast-check';
import {
  announce,
  comeAndGo,
  intrude,
  join,
  leave,
  stall,
  startBroadcast,
  tell,
} from './broadcast-world';
import { everybodyHears, judgeClaims } from './heard-messages';
import type { BroadcastParts, BroadcastWorld } from './invited-people';
import { everybody, PEOPLE, TOPICS } from './invited-people';
import {
  acceptsRequestPosition,
  REQUEST_LOSSES,
  type RequestTrouble,
} from './request-faults';

const RECOVERY_MS = 150_000;
const DELIVERY_MS = 2_000;
const STALLS_MS = [200, 4_000, 40_000, 90_000];
const MOST_RUNNING = 6;
const AMOUNTS = ['none', 'one', 'two', 'all'];

const person = fc.nat({ max: PEOPLE - 1 });
const topic = fc.nat({ max: TOPICS.length - 1 });
const inTopic = () => gen(fc.tuple(person, topic));
const byPerson = () => gen(fc.tuple(person));

const hasRoom = ({ tally }: BroadcastWorld): boolean =>
  tally.running < MOST_RUNNING;

const requestTrouble = (name: RequestTrouble) =>
  defineAction<BroadcastWorld, [number?]>({
    name,
    act: ({ hub }, at) => hub.arm(name, at),
  });

const TALK = [
  defineAction({
    name: 'join',
    enabled: ({ people }: BroadcastWorld) =>
      people.some(({ visits }) => visits.size < TOPICS.length),
    weight: 4,
    sample: inTopic,
    act: join,
  }),
  defineAction({
    name: 'leave',
    enabled: ({ people }: BroadcastWorld) =>
      people.some(({ visits }) => visits.size > 0),
    weight: 3,
    sample: inTopic,
    act: leave,
  }),
  defineAction({
    name: 'comeAndGo',
    weight: 3,
    sample: inTopic,
    act: comeAndGo,
  }),
  defineAction({
    name: 'announce',
    enabled: hasRoom,
    weight: 7,
    sample: () => gen(fc.tuple(topic)),
    act: (world: BroadcastWorld, where: number) => announce(world, [where]),
  }),
  defineAction({
    name: 'announceTogether',
    enabled: hasRoom,
    weight: 2,
    sample: () =>
      gen(fc.tuple(fc.array(topic, { minLength: 2, maxLength: 4 }))),
    act: announce,
  }),
  defineAction({
    name: 'tell',
    enabled: hasRoom,
    weight: 4,
    sample: inTopic,
    act: tell,
  }),
  defineAction({ name: 'intrude', sample: inTopic, act: intrude }),
];

const TROUBLE = [
  defineAction({
    name: 'connectionDies',
    sample: byPerson,
    act: ({ hub }: BroadcastWorld, at: number) => hub.cut(at),
  }),
  defineAction({
    name: 'connectionStalls',
    sample: () => gen(fc.tuple(person, fc.constantFrom(...STALLS_MS))),
    act: stall,
  }),
  defineAction({
    name: 'connectionGoesSilent',
    sample: byPerson,
    act: ({ hub }: BroadcastWorld, at: number) => hub.silence(at),
  }),
  defineAction({
    name: 'hubSleeps',
    act: ({ hub }: BroadcastWorld) => hub.sleep(),
  }),
  defineAction({
    name: 'hubRestarts',
    act: ({ hub }: BroadcastWorld) => hub.restart(),
  }),
  ...REQUEST_LOSSES.map(requestTrouble),
  defineAction({
    name: 'ticketExpires',
    sample: byPerson,
    act: ({ people }: BroadcastWorld, at: number) => {
      const holder = people[at];
      if (holder !== undefined) holder.ticket.isValid = false;
    },
  }),
  defineAction({
    name: 'ticketIsNotSent',
    sample: byPerson,
    act: ({ people }: BroadcastWorld, at: number) => {
      const holder = people[at];
      if (holder !== undefined) holder.ticket.isReachable = false;
    },
  }),
];

const FAULTS: Readonly<Record<string, FaultSpec>> = {
  connectionDies: {
    fault: 'disconnect',
    boundary: 'WebSocket between browser and hub',
    level: 'ordinary',
    contract:
      'A WebSocket can end at any moment. What was on its way is gone, and each side learns of it at its own time.',
  },
  connectionStalls: {
    fault: 'latency',
    boundary: 'WebSocket between browser and hub',
    level: 'harsh',
    contract:
      'A connection can stop moving without anybody being told, for example when a phone changes networks. Later everything arrives in order.',
  },
  connectionGoesSilent: {
    fault: 'partition',
    boundary: 'WebSocket between browser and hub',
    level: 'harsh',
    contract:
      'The path of a connection can disappear for good while both ends believe that it is open. Only a question without an answer shows it.',
  },
  hubSleeps: {
    fault: 'memory-loss',
    boundary: 'Durable Object of the hub',
    level: 'ordinary',
    contract:
      'A Durable Object with hibernating sockets leaves memory between two events. The sockets and their attachments stay, and the constructor runs again.',
  },
  hubRestarts: {
    fault: 'process-restart',
    boundary: 'Durable Object of the hub',
    level: 'harsh',
    contract:
      'A new version or a crash restarts a Durable Object and ends all of its WebSockets.',
  },
  requestIsLost: {
    fault: 'failed-request',
    boundary: 'server to hub, on the way there',
    level: 'ordinary',
    contract:
      'A request to a Durable Object can fail before the object sees it.',
  },
  answerIsLost: {
    fault: 'delayed-acknowledgement',
    boundary: 'server to hub, on the way back',
    level: 'harsh',
    contract:
      'A request to a Durable Object can fail after the object did the work.',
  },
  ticketExpires: {
    fault: 'session-expiry',
    boundary: 'ticket that opens the connection',
    level: 'ordinary',
    contract:
      'A ticket is good for a short time. The server refuses an old one, and the client asks for a new one.',
  },
  ticketIsNotSent: {
    fault: 'failed-request',
    boundary: 'request for the ticket',
    level: 'ordinary',
    contract: 'An HTTP request can fail; the client only learns that it did.',
  },
};

const HUB_TESTS = 'platform/pubsub/pubsub-websocket-harness/tests/hub.test.ts';
const LIFECYCLE =
  'platform/pubsub/pubsub-websocket-harness/tests/connection-lifecycle.test.ts';
const CONTRACT_TESTS =
  'platform/pubsub/pubsub-contract-harness/src/contract-core.ts';

const BROADCAST_INVARIANTS = keptContracts(
  {
    domain: 'realtime',
    findingsOf: ({ findings }: BroadcastWorld) => findings,
    judge: judgeClaims,
  },
  [
    {
      rule: 'invited',
      timing: 'step',
      guarantee: 'safety',
      id: 'broadcast.only-guests-hear-a-topic',
      contract:
        'Nobody hears a topic that the server did not grant to them, and nobody can speak in one.',
      scope: 'every person and topic',
      severity: 'critical',
      evidence: 'the person and the topic',
      basis: HUB_TESTS,
      trust: 'proven',
    },
    {
      rule: 'said',
      timing: 'step',
      guarantee: 'safety',
      id: 'broadcast.a-message-is-heard-once-where-it-was-said',
      contract:
        'A person hears a message only in the topic it was sent to, at most once, and never after leaving that topic.',
      scope: 'every message that was heard',
      severity: 'high',
      evidence: 'the person and the message',
      basis: CONTRACT_TESTS,
      trust: 'proven',
    },
    {
      rule: 'order',
      timing: 'step',
      guarantee: 'safety',
      id: 'broadcast.messages-keep-their-order',
      contract:
        'When one message was accepted before the next was sent, nobody hears them the other way round.',
      scope: 'the messages of one topic that a person heard',
      severity: 'high',
      evidence: 'the two messages',
      basis:
        'platform/testing/storage-and-pubsub-scenarios-harness/tests/broadcast-order.test.ts',
      trust: 'proven',
    },
    {
      rule: 'missed',
      timing: 'step',
      guarantee: 'safety',
      id: 'broadcast.connected-means-nothing-is-missed',
      contract:
        'A client says connected only when the hub has accepted every subscription. While it says so and keeps its connection, it hears every message.',
      scope: 'every message sent while a listener said it was connected',
      severity: 'high',
      evidence: 'the person and the message that never came',
      basis: LIFECYCLE,
      trust: 'proven',
    },
    {
      rule: 'back',
      timing: 'settled',
      guarantee: 'recovery',
      id: 'broadcast.everybody-comes-back',
      contract:
        'After the last fault every client connects again by itself and hears the next message in all of its topics.',
      scope: 'every person',
      severity: 'critical',
      evidence: 'who is still away and what they missed',
      basis: 'platform/pubsub/pubsub-contract-harness/src/contract-status.ts',
      trust: 'proven',
    },
    {
      rule: 'ended',
      timing: 'settled',
      guarantee: 'liveness',
      id: 'broadcast.a-publish-always-ends',
      contract:
        'Every publish succeeds or fails; none waits for ever once the connections are back.',
      scope: 'every publish',
      severity: 'high',
      evidence: 'the number of publishes without an end',
      basis: CONTRACT_TESTS,
      trust: 'proven',
    },
  ]
);

function observeBroadcast(world: BroadcastWorld): Observation {
  const { people, tally, hub, claims } = world;
  const [first, second, third] = people.map(
    ({ pubsub, visits }) =>
      `${pubsub.status()} in ${AMOUNTS[visits.size] ?? 'all'}`
  );
  return {
    first,
    second,
    third,
    latest: tally.latest,
    running: tally.running,
    ...hub.state(),
    onTheirWay: claims.length,
  };
}

async function settleBroadcast({
  run,
  surface,
}: ScenarioProbe<BroadcastWorld>): Promise<void> {
  const { hub, people, said, tally, findings } = surface;
  hub.calm();
  for (const { ticket } of people) ticket.isReachable = true;
  await run.advanceTime(RECOVERY_MS);
  judgeClaims(surface);
  const since = said.length;
  for (const [where] of TOPICS.entries()) announce(surface, [where]);
  for (const { at } of people) tell(surface, at, 0);
  await run.advanceTime(DELIVERY_MS);
  judgeClaims(surface);
  const problem = everybodyHears(surface, since);
  if (problem !== null) breakRule(findings, 'back', problem);
  if (tally.running > 0)
    breakRule(findings, 'ended', `${String(tally.running)} have no end`);
}

const isIndex = (value: unknown, below: number): boolean =>
  Number.isInteger(value) && Number(value) >= 0 && Number(value) < below;

function isBroadcastFault({ action, args }: ScenarioStep): boolean {
  if (REQUEST_LOSSES.some((name) => name === action))
    return acceptsRequestPosition(args);
  if (action === 'hubSleeps' || action === 'hubRestarts')
    return args.length === 0;
  if (!isIndex(args[0], PEOPLE)) return false;
  if (action === 'connectionStalls')
    return args.length === 2 && isIndex(args[1], 100_000);
  return args.length === 1;
}

function isBroadcastStep({ action, args }: ScenarioStep): boolean {
  const [first, second] = args;
  if (Object.hasOwn(FAULTS, action)) return isBroadcastFault({ action, args });
  if (action === 'announce') return isIndex(first, TOPICS.length);
  if (action === 'announceTogether')
    return (
      Array.isArray(first) &&
      first.length > 1 &&
      first.every((where) => isIndex(where, TOPICS.length))
    );
  return (
    (first === undefined || isIndex(first, PEOPLE)) &&
    (second === undefined || isIndex(second, TOPICS.length))
  );
}

function watchBroadcast(
  { hub }: BroadcastWorld,
  _step: ScenarioStep,
  initial: boolean
) {
  const finish = hub.faults.watch(...Object.keys(FAULTS));
  return (): FaultSites => {
    hub.offerFaults(everybody(), STALLS_MS);
    const sites = finish();
    if (!initial) return sites;
    const opening = (name: string) =>
      (sites[name] ?? []).map((site) => ({
        ...site,
        placement: 'initial' as const,
      }));
    return {
      ...sites,
      ticketExpires: opening('ticketExpires'),
      ticketIsNotSent: opening('ticketIsNotSent'),
    };
  };
}

export function broadcastTarget(
  id: string,
  parts: BroadcastParts
): ScenarioTarget {
  const system = defineSystem<BroadcastWorld>({
    name: id,
    runtimes: [
      defineRuntime({
        default: true,
        name: 'virtual',
        create: () => virtualTimeRuntime(),
      }),
    ],
    create: (session) => startBroadcast(session, parts),
    actions: [...TALK, ...TROUBLE],
  });
  return systemTarget<BroadcastWorld>({
    id,
    title: 'Broadcast: a hub, its publishers and three listeners',
    domain: 'realtime',
    sources: [
      'platform/pubsub/pubsub-shared',
      'platform/pubsub/pubsub-websocket-shared',
      'platform/pubsub/pubsub-websocket-server',
    ],
    mechanisms: ['model-based', 'invariant', 'fault-injection', 'concurrency'],
    simulation:
      'The real client, hub and publisher over simulated WebSockets that keep their order. The Durable Object is a stand-in with attachments and sleep; the limit that the platform puts on the size of an attachment is not simulated.',
    system,
    accepts: isBroadcastStep,
    overlapping: [
      'join',
      'leave',
      'comeAndGo',
      'announce',
      'announceTogether',
      'tell',
      'connectionDies',
      'hubSleeps',
      'hubRestarts',
    ],
    faults: FAULTS,
    watchFaults: watchBroadcast,
    invariants: BROADCAST_INVARIANTS,
    observe: observeBroadcast,
    settle: settleBroadcast,
    elapse: { minMs: 100, maxMs: 40_000 },
    maxSteps: 40,
  });
}

export const BROADCAST_TARGET = broadcastTarget('infrastructure/broadcast', {});
