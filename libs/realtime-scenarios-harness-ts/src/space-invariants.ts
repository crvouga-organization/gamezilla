import { SpaceMembersRoomAttr } from '@libs/spaces-shared-ts/space-members-messages';
import { BrokenContract } from '@pkgs/deterministic-scenario-shared-ts/broken-contract';
import type { SystemInvariant } from '@pkgs/deterministic-scenario-shared-ts/system-definition';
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

export const COMMANDS_WHILE_QUIET = 10;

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
    basis: 'specs/spaces/space-lifecycle.feature',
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
    basis: 'specs/spaces/space-roles.dmn',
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
    basis: 'specs/spaces/space-stop.feature',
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
    basis: 'specs/spaces/space-host-leaves.feature',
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
    basis: 'specs/spaces/space-roles.dmn',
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
    basis: 'specs/spaces/space-roles.dmn',
    ...keepsRule('members-only', 'an outsider changed the space'),
  },
  {
    ...STEP,
    id: 'spaces.only-the-controlling-device-acts',
    contract:
      'Of all devices of one person, only the one in control changes the space.',
    domain: 'spaces',
    guarantee: 'safety',
    scope: 'every event a person wrote to the room',
    severity: 'high',
    evidence: 'the author, the event and its place in the log',
    basis: 'specs/spaces/space-device-control.feature',
    ...keepsRule('one-device-acts', 'a device without control acted'),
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
    basis: 'pkgs/room-root-shared-ts/src/tiger-invariants.ts',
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
    basis: 'specs/runtime/cost-efficiency.openslo.yaml',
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
    basis: 'specs/spaces/space-interruption-recovery.feature',
    check: async ({ run }) => {
      await run.until(devicesBehind, { pred: (behind) => behind === '' });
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
    basis: 'pkgs/room-root-client-ts/src/room-client.ts',
    check: ({ surface: { deviceTimers } }) => {
      const running = deviceTimers
        .devices()
        .filter((device) => deviceTimers.running(device) > 0);
      if (running.length > 0)
        throw new BrokenContract(
          'a closed space still runs timers',
          running
            .map((id) => `${id}: ${String(deviceTimers.running(id))}`)
            .join(', ')
        );
    },
  },
];

export function devicesBehind(world: SpaceWorld): string {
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
