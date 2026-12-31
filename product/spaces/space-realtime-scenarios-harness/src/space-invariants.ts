import { BrokenContract } from '@platform/deterministic-scenario-shared/broken-contract';
import type { SystemInvariant } from '@platform/deterministic-scenario-shared/system-definition';
import { connected, crashedIds } from '@platform/room-harness/observations';
import { SpaceMembersRoomAttr } from '@product/spaces-shared/space-members-messages';
import { devicesInTheSpace } from './space-actions';
import type { SpaceRule } from './space-audit';
import type { SpaceWorld } from './space-world';
import { deviceState, serverState, spaceStateShown } from './space-world';

const STEP = {
  timing: 'step',
  needs: ['virtualTime'],
  trust: 'proven',
} as const;
const SETTLED = {
  timing: 'settled',
  needs: ['virtualTime', 'partition'],
  trust: 'proven',
} as const;

const COMMANDS_WHILE_QUIET = 10;
const ANSWER_GRACE_MS = 1_000;

function keepsRule(
  rule: SpaceRule,
  claim: string
): Pick<SystemInvariant<SpaceWorld>, 'check'> {
  return {
    check: ({ surface: { audit } }) => {
      const evidence = audit.brokenBy(rule);
      if (evidence !== null) throw new BrokenContract(claim, evidence);
    },
  };
}

function restingTimers(
  { deviceTimers }: SpaceWorld,
  closed: readonly string[]
): void {
  const running = closed.filter((device) => deviceTimers.running(device) > 0);
  if (running.length > 0)
    throw new BrokenContract(
      'a closed space still runs timers',
      running
        .map((id) => `${id}: ${String(deviceTimers.running(id))}`)
        .join(', ')
    );
}

function seatedPeople(world: SpaceWorld): readonly string[] {
  return Object.keys(
    SpaceMembersRoomAttr.seats.from(serverState(world))
  ).sort();
}

const MEMBERSHIP: readonly SystemInvariant<SpaceWorld>[] = [
  {
    ...STEP,
    id: 'spaces.one-membership-per-person',
    contract:
      'Once every membership change has reached the room, the people seated there are exactly the people who joined and did not leave, each once.',
    domain: 'spaces',
    guarantee: 'transaction',
    scope: 'the seats of one space and its membership',
    severity: 'critical',
    evidence: 'the people seated and the people who are members',
    basis: 'product/spaces/specs/space-lifecycle.feature',
    check: ({ surface: world }) => {
      if (world.kit.isServerCrashed()) return;
      if (world.membership.waiting().length > 0) return;
      if (world.membership.stopped()) return;
      const seated = seatedPeople(world).join(', ');
      const members = world.membership.people().join(', ');
      if (seated !== members)
        throw new BrokenContract(
          'the room seats other people than the members of the space',
          `seated: ${seated}; members: ${members}`
        );
    },
  },
  {
    ...STEP,
    id: 'spaces.only-the-service-changes-membership',
    contract:
      'Nobody can seat or remove a person, end the space or name its host by sending the room a command.',
    domain: 'spaces',
    guarantee: 'safety',
    scope: 'every event a person wrote to the room',
    severity: 'critical',
    evidence: 'the author, the event and its place in the log',
    basis: 'product/spaces/specs/space-roles.dmn',
    ...keepsRule(
      'service-decides',
      'a person changed the membership of the space'
    ),
  },
  {
    ...STEP,
    id: 'spaces.stopped-stays-stopped',
    contract:
      'A stopped space has nobody seated and stays stopped, whatever arrives later.',
    domain: 'spaces',
    guarantee: 'safety',
    scope: 'the room state after the space was stopped',
    severity: 'high',
    evidence: 'the people seated and the stopped mark',
    basis: 'product/spaces/specs/space-stop.feature',
    check: ({ surface: world }) => {
      const { membership, kit } = world;
      if (!membership.stopped() || membership.waiting().length > 0) return;
      if (kit.isServerCrashed()) return;
      const seated = seatedPeople(world);
      const stopped = SpaceMembersRoomAttr.stopped.from(serverState(world));
      if (!stopped || seated.length > 0)
        throw new BrokenContract(
          'the stopped space is open again',
          `stopped: ${String(stopped)}; seated: ${seated.join(', ')}`
        );
    },
  },
];

const RIGHTS: readonly SystemInvariant<SpaceWorld>[] = [
  {
    ...STEP,
    id: 'spaces.host-is-the-founder',
    contract:
      'The person who started the space is its only host. Nobody inherits hosting.',
    domain: 'spaces',
    guarantee: 'safety',
    scope: 'the host the room shows after every event',
    severity: 'critical',
    evidence: 'the host and its place in the log',
    basis: 'product/spaces/specs/space-host-leaves.feature',
    ...keepsRule('host-stays', 'somebody else hosts the space'),
  },
  {
    ...STEP,
    id: 'spaces.only-the-host-leads',
    contract:
      'Only the host chooses the game, changes what the space shows or renames it.',
    domain: 'spaces',
    guarantee: 'safety',
    scope: 'every event a person wrote to the room',
    severity: 'critical',
    evidence: 'the author, the event and its place in the log',
    basis: 'product/spaces/specs/space-roles.dmn',
    ...keepsRule('host-leads', 'a guest led the space'),
  },
  {
    ...STEP,
    id: 'spaces.outsiders-change-nothing',
    contract: 'Somebody who is not in the space changes nothing in it.',
    domain: 'spaces',
    guarantee: 'safety',
    scope: 'every event a person wrote to the room',
    severity: 'critical',
    evidence: 'the author, the event and its place in the log',
    basis: 'product/spaces/specs/space-roles.dmn',
    ...keepsRule('members-only', 'an outsider changed the space'),
  },
  {
    ...STEP,
    id: 'spaces.only-the-controlling-device-acts',
    contract:
      'Of all devices of one person, only the one in control changes the space. Leaving the space ends its control.',
    domain: 'spaces',
    guarantee: 'safety',
    scope: 'every event a person wrote to the room',
    severity: 'high',
    evidence: 'the author, the event and its place in the log',
    basis: 'product/spaces/specs/space-device-control.feature',
    ...keepsRule('one-device-acts', 'a device without control acted'),
  },
  {
    ...STEP,
    id: 'spaces.one-handoff-wins',
    contract:
      'A device takes control only from the control its request names, so of two requests based on the same control exactly one wins.',
    domain: 'spaces',
    guarantee: 'transaction',
    scope: 'every accepted request to take control',
    severity: 'high',
    evidence: 'the author, the event and its place in the log',
    basis: 'product/spaces/specs/space-device-control.feature',
    ...keepsRule('one-handoff-wins', 'an outdated request took control'),
  },
  {
    ...STEP,
    id: 'spaces.ended-session-changes-nothing',
    contract:
      'Once the session of a device has ended, nothing it sends changes the space until it was admitted again.',
    domain: 'spaces',
    guarantee: 'safety',
    scope: 'every event a person wrote to the room',
    severity: 'critical',
    evidence: 'the author, the event and its place in the log',
    basis:
      'platform/room/room-harness/tests/session-readmission.contract.test.ts',
    ...keepsRule('admitted-only', 'a device acted after its session ended'),
  },
];

const ROOM: readonly SystemInvariant<SpaceWorld>[] = [
  {
    ...STEP,
    id: 'spaces.room-keeps-its-log',
    property: 'invariants',
    contract:
      'The room is its event log: numbered without gaps, one outcome per command, and every unsent command also in durable storage.',
    domain: 'persistence',
    guarantee: 'transaction',
    scope: 'the log, the command outcomes and the durable queues',
    severity: 'critical',
    evidence: 'the broken law and the values that differ',
    basis: 'platform/room/room-harness/src/tiger-invariants.ts',
  },
  {
    ...STEP,
    id: 'spaces.quiet-space-stays-quiet',
    contract: `While nobody does anything, the devices of a space let its room rest: they send at most ${String(COMMANDS_WHILE_QUIET)} commands of their own.`,
    domain: 'resources',
    guarantee: 'resource',
    scope: 'commands that reached the room since somebody last acted',
    severity: 'high',
    evidence: 'the commands nobody asked for, by kind',
    basis: 'product/app-shell/specs/cost-efficiency.openslo.yaml',
    trust: 'proven',
    check: ({ surface: { traffic } }) => {
      const sent = traffic.unprompted();
      if (sent.length <= COMMANDS_WHILE_QUIET) return;
      const kinds = [...new Set(sent)].sort().join(', ');
      throw new BrokenContract(
        `devices keep sending commands nobody asked for: ${kinds}`,
        `${String(sent.length)} commands`
      );
    },
  },
  {
    ...SETTLED,
    id: 'spaces.members-agree-after-recovery',
    contract:
      'Once every fault is lifted, every device in the space shows the state of the room and has nothing left to send.',
    domain: 'recovery',
    guarantee: 'recovery',
    scope: 'every device of every member and the room',
    severity: 'high',
    evidence: 'the devices that differ and what they still have to send',
    basis: 'product/spaces/specs/space-interruption-recovery.feature',
    check: async ({ run }) => {
      await run.until(devicesBehind, { pred: (behind) => behind === '' });
    },
  },
  {
    ...STEP,
    id: 'spaces.silent-connection-is-replaced',
    contract:
      'A device that has waited 10 seconds for the first answer on an open connection opens it afresh. While its own new connections stay silent too, it waits twice as long each time, up to a minute, and rests after seven. A connection that dropped by itself starts over with 10 seconds.',
    domain: 'recovery',
    guarantee: 'recovery',
    scope: 'every connected device that does not know the room yet',
    severity: 'medium',
    evidence: 'the devices and how long they have waited',
    basis: 'platform/room/room-client/tests/room-sync-retry.test.ts',
    check: ({ surface: world }) => {
      const waiting = connected(world).filter(
        (device) =>
          world.kit.clients.get(device)?.isSynced() === false &&
          world.connections.unansweredMs(device) >
            world.connections.patienceMs(device) + ANSWER_GRACE_MS
      );
      if (waiting.length > 0)
        throw new BrokenContract(
          'a device keeps waiting on a silent connection',
          waiting
            .map(
              (id) => `${id}: ${String(world.connections.unansweredMs(id))} ms`
            )
            .join(', ')
        );
    },
  },
  {
    ...STEP,
    id: 'spaces.closed-space-rests',
    contract:
      'As soon as a device has closed the space none of its timers run, whatever was still under way.',
    domain: 'resources',
    guarantee: 'resource',
    scope: 'the timers of every device whose space is closed',
    severity: 'medium',
    evidence: 'the devices and how many timers they still run',
    basis: 'platform/room/room-client/tests/room-sync-retry.test.ts',
    check: ({ surface: world }) => {
      restingTimers(world, crashedIds(world));
    },
  },
  {
    id: 'spaces.nothing-ticks-after-closing',
    timing: 'closed',
    needs: ['virtualTime'],
    trust: 'proven',
    contract: 'A device that closed the space runs none of its timers.',
    domain: 'resources',
    guarantee: 'resource',
    scope: 'the timers every device started for the space',
    severity: 'medium',
    evidence: 'the devices and how many timers they still run',
    basis: 'platform/room/room-client/src/room-client.ts',
    check: ({ surface: world }) => {
      restingTimers(world, world.deviceTimers.devices());
    },
  },
];

function devicesBehind(world: SpaceWorld): string {
  const shown = spaceStateShown(serverState(world));
  return devicesInTheSpace(world)
    .flatMap((device) => {
      const waiting =
        world.kit.clients.get(device)?.room()?.diagnostics.pendingIds()
          .length ?? 0;
      const same = spaceStateShown(deviceState(world, device)) === shown;
      if (same && waiting === 0) return [];
      const what = same ? '' : ' shows another state';
      return [`${device}${what}, ${String(waiting)} to send`];
    })
    .join('; ');
}

export const SPACE_INVARIANTS: readonly SystemInvariant<SpaceWorld>[] = [
  ...MEMBERSHIP,
  ...RIGHTS,
  ...ROOM,
];
