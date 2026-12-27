import { BrokenContract } from '@platform/deterministic-scenario-shared/broken-contract';
import type { SystemInvariant } from '@platform/deterministic-scenario-shared/system-definition';
import { gameSessionTerminal } from '@product/game-session-shared/game-session-state';
import { Increment } from '@product/spaces-shared/counter';
import type { SpaceLook } from './space-look';
import { roomState } from './space-look';
import { HOST, PEOPLE } from './space-people';
import { gameIn } from './space-play';
import { isKnownOut } from './space-record';
import type { SpaceWorld } from './space-world';
import { seen } from './space-world';

const STEP = {
  timing: 'step',
  domain: 'spaces',
  needs: ['virtualTime'],
} as const;
const SETTLED = {
  timing: 'settled',
  domain: 'spaces',
  needs: ['virtualTime'],
} as const;

type Evidence = string | null;

function holds(
  claim: string,
  evidenceIn: (
    world: SpaceWorld,
    now: SpaceLook
  ) => Evidence | Promise<Evidence>
): Pick<SystemInvariant<SpaceWorld>, 'check'> {
  return {
    check: async ({ surface: world }) => {
      const evidence = await evidenceIn(world, seen(world));
      if (evidence !== null) throw new BrokenContract(claim, evidence);
    },
  };
}

function listed(people: readonly string[]): string {
  return people.length === 0 ? 'nobody' : [...people].sort().join(', ');
}

function peopleWho(
  concerns: (person: string) => boolean,
  told: (person: string) => string = (person) => person
): Evidence {
  const concerned = PEOPLE.filter(concerns);
  return concerned.length === 0 ? null : concerned.map(told).join('; ');
}

function membersIn({ stored, storedAsStopped }: SpaceLook): readonly string[] {
  return storedAsStopped
    ? []
    : PEOPLE.filter((person) => stored[person] === 'in');
}

function isDelivered({ undelivered }: SpaceLook, save: string | null): boolean {
  return save !== null && !undelivered.has(save);
}

const STORED: readonly SystemInvariant<SpaceWorld>[] = [
  {
    ...STEP,
    id: 'space-membership.database-keeps-who-is-in',
    contract:
      'The database says who is in the space, who was only added, and whether it was stopped, exactly as people chose. Adding a removed person again does not bring back their participation.',
    guarantee: 'transaction',
    scope: 'the space and its people in the database',
    severity: 'critical',
    evidence: 'the people whose stored place differs from what they chose',
    basis: 'product/spaces/specs/space-add-person.feature',
    trust: 'proven',
    ...holds('the database keeps another membership', ({ record }, now) => {
      if (now.storedAsStopped !== (record.stoppedBy() !== null))
        return `stored as stopped: ${String(now.storedAsStopped)}`;
      return peopleWho(
        (person) => now.stored[person] !== record.placeOf(person),
        (person) =>
          `${person} is ${String(now.stored[person])}, not ${record.placeOf(person)}`
      );
    }),
  },
];

const GAMES: readonly SystemInvariant<SpaceWorld>[] = [
  {
    ...STEP,
    id: 'space-membership.only-a-departure-ends-a-game',
    contract:
      'A game under way that nobody finishes ends only when a player leaves the space after it started or the space stops. A departure from before the game does not end it, however late the room hears of it.',
    guarantee: 'safety',
    scope: 'every game two members started',
    severity: 'critical',
    evidence: 'how the game ended and who played it',
    basis: 'product/play/specs/game-session-completion.feature',
    trust: 'proven',
    ...holds('a game ended although both players stayed', (world) => {
      const { record, games } = world;
      const game = gameIn(roomState(world));
      const started = games.find(({ id }) => id === game?.id);
      if (game === null || started === undefined) return null;
      if (!gameSessionTerminal(game) || record.stoppedBy() !== null)
        return null;
      const { players } = started;
      const somebodyLeft = players.some(
        ({ person, departures }) => record.departuresOf(person) > departures
      );
      return somebodyLeft
        ? null
        : `${game.status} by ${String(game.outcomeReason || game.outcome)}; players: ${listed(players.map(({ person }) => person))}`;
    }),
  },
];

const HOSTING: readonly SystemInvariant<SpaceWorld>[] = [
  {
    ...STEP,
    id: 'space-membership.host-keeps-the-seat',
    contract:
      'From its founding until it is stopped, the room of a space seats its host, whoever else comes, goes or is removed.',
    guarantee: 'safety',
    scope: 'the seats and the host of the room',
    severity: 'critical',
    evidence: 'the people seated and the host the room names',
    basis: 'product/spaces/specs/space-host-leaves.feature',
    trust: 'proven',
    ...holds('the host lost their seat', ({ founding, record }, now) =>
      !isDelivered(now, founding) ||
      record.stoppedBy() !== null ||
      (now.host === HOST && now.seated.includes(HOST))
        ? null
        : `seated: ${listed(now.seated)}; host: ${String(now.host)}`
    ),
  },
  {
    ...STEP,
    id: 'space-membership.stopped-space-stays-empty',
    contract:
      'Once its room knows that a space was stopped, nobody is seated there again, whatever arrives later.',
    guarantee: 'safety',
    scope: 'the seats of the room after the stop was delivered',
    severity: 'critical',
    evidence: 'the people seated and whether the room is stopped',
    basis: 'product/spaces/specs/space-disconnect-reconnect.feature',
    trust: 'proven',
    ...holds('the stopped space is open again', ({ record }, now) =>
      !isDelivered(now, record.stoppedBy()) ||
      (now.stopped && now.seated.length === 0)
        ? null
        : `stopped: ${String(now.stopped)}; seated: ${listed(now.seated)}`
    ),
  },
];

const DEPARTURES: readonly SystemInvariant<SpaceWorld>[] = [
  {
    ...STEP,
    id: 'space-membership.departed-cannot-act',
    contract:
      'Somebody who is not in the space does nothing in it: once the room knows that they left or were removed, it refuses their commands.',
    guarantee: 'safety',
    scope: 'every command of somebody who is out, on any connection',
    severity: 'critical',
    evidence: 'the people whose commands the room accepted',
    basis: 'product/spaces/specs/space-roles.dmn',
    trust: 'proven',
    ...holds('somebody who is out changed the space', ({ intrusions }) =>
      intrusions.length === 0 ? null : listed(intrusions)
    ),
  },
  {
    ...STEP,
    id: 'space-membership.departed-lose-their-connection',
    contract:
      'Once the room knows that somebody left or was removed, or that the space was stopped, the connection they opened as a member is closed.',
    guarantee: 'safety',
    scope: 'the connections people opened while they were members',
    severity: 'high',
    evidence: 'the people who are out and still connected as members',
    basis: 'product/spaces/space-scenarios-harness/tests/room-delivery.test.ts',
    trust: 'proven',
    ...holds('somebody who is out is still connected', ({ record }, now) =>
      peopleWho(
        (person) =>
          now.connectedAsMembers.includes(person) &&
          isKnownOut(record, now.undelivered, person)
      )
    ),
  },
  {
    ...STEP,
    id: 'space-membership.departure-is-told-once',
    contract:
      'The room tells of a departure at most once, however often it is delivered.',
    guarantee: 'transaction',
    scope: 'the departures in the log of the room',
    severity: 'medium',
    evidence: 'the people, how often they left and how often it was told',
    basis: 'product/spaces/space-scenarios-harness/tests/room-delivery.test.ts',
    trust: 'proven',
    ...holds('a departure was told again', ({ record }, { departuresTold }) =>
      peopleWho(
        (person) => (departuresTold[person] ?? 0) > record.departuresOf(person),
        (person) =>
          `${person} left ${String(record.departuresOf(person))} times, told ${String(departuresTold[person])} times`
      )
    ),
  },
];

const SEATS: readonly SystemInvariant<SpaceWorld>[] = [
  {
    ...STEP,
    id: 'space-membership.seats-are-the-members',
    contract:
      'Once every change has been delivered, the people seated in the room are exactly the members in the database, in whatever order the changes arrived.',
    guarantee: 'eventual',
    scope: 'the seats of the room and the people in the database',
    severity: 'critical',
    evidence: 'the people seated and the members',
    basis: 'product/spaces/specs/space-live-presence.feature',
    trust: 'proven',
    ...holds('the room seats other people than the members', (_world, now) => {
      if (now.undelivered.size > 0) return null;
      const seated = listed(now.seated);
      const members = listed(membersIn(now));
      return seated === members
        ? null
        : `seated: ${seated}; members: ${members}`;
    }),
  },
];

const RECOVERY: readonly SystemInvariant<SpaceWorld>[] = [
  {
    ...SETTLED,
    id: 'space-membership.every-change-arrives',
    contract:
      'Once the room can be reached and workers run again, every change is delivered within a bounded time, and none is delivered for ever.',
    guarantee: 'recovery',
    scope: 'the changes that still wait after recovery',
    severity: 'critical',
    evidence: 'the changes that still wait',
    basis: 'product/spaces/space-scenarios-harness/tests/room-delivery.test.ts',
    trust: 'proven',
    ...holds('a change never arrives', (_world, { undelivered }) =>
      undelivered.size === 0 ? null : [...undelivered].join(', ')
    ),
  },
  {
    ...SETTLED,
    id: 'space-membership.members-are-let-in',
    contract:
      'After recovery every member is connected and takes part, however often they left or were removed before.',
    guarantee: 'liveness',
    scope: 'every member of a space that was not stopped',
    severity: 'critical',
    evidence: 'the members and what became of a command they sent',
    basis: 'product/spaces/specs/space-remove-person.feature',
    trust: 'proven',
    ...holds('a member cannot take part', async ({ record, phones }) => {
      const answers = await Promise.all(
        record
          .members()
          .map(
            async (person) =>
              [person, await phones.send(person, Increment({}))] as const
          )
      );
      const refused = answers.filter(([, answer]) => answer !== 'committed');
      return refused.length === 0
        ? null
        : refused.map(([person, answer]) => `${person}: ${answer}`).join('; ');
    }),
  },
];

export const SPACE_INVARIANTS: readonly SystemInvariant<SpaceWorld>[] = [
  ...STORED,
  ...GAMES,
  ...HOSTING,
  ...DEPARTURES,
  ...SEATS,
  ...RECOVERY,
];
