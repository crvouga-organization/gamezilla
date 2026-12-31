import { present } from '@platform/assert-shared/present';
import { BrokenContract } from '@platform/deterministic-scenario-shared/broken-contract';
import type { SystemInvariant } from '@platform/deterministic-scenario-shared/system-definition';
import type { Domain } from '@platform/deterministic-scenario-shared/taxonomy';
import type { ProductHarness } from '@product/test-world-harness/harness';
import type { Holder, Member } from './cast';
import { GUEST, memberOn } from './cast';
import { is } from './commands';
import type { GameFacts, JourneyModel, SpaceFacts } from './journey-model';
import { devicesOf, mayBeInside, memberHere } from './journey-model';
import {
  isOwedTheSpace,
  maySeeInTheLobby,
  STEP_INVARIANTS,
} from './journey-system';
import type { JourneyWorld } from './journey-world';
import { worldOf } from './journey-world';
import { movesIn } from './playable-games';
import type { Breach } from './standing-rules';
import {
  CONTROLLING,
  describeTie,
  fits,
  loneDeviceWaits,
  oneDeviceActs,
  TIES,
  theSides,
} from './standing-rules';
import type { DeviceView, SpaceView, Survey, Visit } from './survey';
import {
  boardOf,
  gameFits,
  hasGame,
  isInside,
  isOver,
  LOBBY,
  movesOn,
  tiesSeen,
  visitsTo,
} from './survey';

type Settled = Survey & { readonly world: JourneyWorld };

type Claim = {
  readonly id: string;
  readonly domain: Domain;
  readonly contract: string;
  readonly scope: string;
  readonly evidence: string;
  readonly basis: string;
  readonly severity: 'critical' | 'high' | 'medium';
  readonly broken: (settled: Settled) => Breach | null;
};

function settledInvariant({
  broken,
  ...spec
}: Claim): SystemInvariant<ProductHarness> {
  return {
    ...spec,
    guarantee: 'quiescent',
    timing: 'settled',
    needs: [],
    trust: 'proven',
    check: ({ surface }) => {
      const world = worldOf(surface);
      const survey = present(world.seen.survey, 'the survey after settling');
      const breach = broken({ ...survey, world });
      if (breach !== null)
        throw new BrokenContract(
          `${breach.what}. ${spec.contract}`,
          breach.shown
        );
    },
  };
}

function firstOf<T>(
  items: readonly T[],
  look: (item: T) => Breach | null
): Breach | null {
  for (const item of items) {
    const breach = look(item);
    if (breach !== null) return breach;
  }
  return null;
}

function memberOf({ device, holder }: DeviceView): Member | null {
  return holder === 'someone else' ? null : memberOn(device, holder);
}

function wrongHolder(
  shown: DeviceView['holder'],
  possible: readonly Holder[]
): string {
  if (shown === 'someone else') return 'An unknown account is signed in';
  if (shown === GUEST) return 'Nobody is signed in any more';
  return possible.includes(GUEST)
    ? 'An account is still signed in'
    : 'Another account is signed in';
}

function isOnlyDevice(model: JourneyModel, [visit]: readonly Visit[]): boolean {
  const member = visit === undefined ? null : memberOf(visit.view);
  return member !== null && devicesOf(model, member).length === 1;
}

function whoIsThere(visits: readonly Visit[]): readonly string[] {
  const people = new Set(visits.map(({ view: { memberId } }) => memberId));
  return [...people].filter((id) => id !== null).sort();
}

function wrongPresence(count: number | null, there: number): string {
  if (count === null) return 'Nobody is counted';
  if (count === there) return 'Somebody who is there is not known';
  return count > there
    ? 'Too many people are counted'
    : 'Too few people are counted';
}

function whoGotIn({ visitors }: SpaceFacts, member: Member | null): string {
  if (member === null) return 'An unknown account is inside';
  return visitors.has(member)
    ? 'Somebody who left or was removed is inside'
    : 'Somebody who never joined is inside';
}

function wrongGame(
  space: SpaceView,
  { game: { line }, progress }: GameFacts
): string {
  if (!hasGame(space)) return 'A running game is missing';
  const isPlayed = progress
    .possible()
    .some(
      (state) => line.slice(0, movesIn(state)).join(' ') === movesOn(space)
    );
  return isPlayed
    ? 'The moves lead to another result'
    : 'Other moves were made';
}

export const KNOWN_TO_THE_SERVER = {
  id: 'accounts.server-knows-who-is-here',
  domain: 'auth',
  contract:
    'The server knows each device by the person the device itself goes by, guests included. Only a new guest who has not needed the server yet is unknown to it, and the device says so.',
  scope: 'every device in use, once every outage is over',
  severity: 'critical',
  evidence: 'the person a device goes by and the one the server has for it',
  basis: 'product/auth/specs/sign-in-ends.feature',
} as const;

export function strangerOn({
  device,
  memberId,
  knownAs,
  unmetGuest,
}: Pick<
  DeviceView,
  'device' | 'memberId' | 'knownAs' | 'unmetGuest'
>): Breach | null {
  const isUnmet = memberId !== null && memberId === unmetGuest;
  if (memberId !== null && knownAs === (isUnmet ? null : memberId)) return null;
  return {
    what: `The server knows ${knownAs === null ? 'nobody' : 'somebody else'} there`,
    shown: `${device} goes by ${memberId ?? 'nobody'}, the server has ${knownAs ?? 'nobody'}`,
  };
}

const CLAIMS: readonly Claim[] = [
  {
    id: 'accounts.device-shows-its-account',
    domain: 'auth',
    contract:
      'Each device shows the account that was signed in to on it, or a guest once that account signed out.',
    scope: 'every device in use, once every outage is over',
    severity: 'critical',
    evidence: 'the device, the account it shows and the accounts it may show',
    basis: 'product/auth/specs/sign-in-ends.feature',
    broken: ({ world, views }) =>
      firstOf(views, ({ device, holder }) => {
        const possible = world.model.devices[device].holder.possible();
        return possible.some((one) => one === holder)
          ? null
          : {
              what: wrongHolder(holder, possible),
              shown: `${device} shows ${holder}, expected ${possible.join(' or ')}`,
            };
      }),
  },
  {
    ...KNOWN_TO_THE_SERVER,
    broken: ({ views }) => firstOf(views, strangerOn),
  },
  {
    id: 'accounts.guests-see-nothing-private',
    domain: 'auth',
    contract:
      'After somebody signs out of a device, a guest on it sees no friends, no requests and only the spaces that the guest joined.',
    scope: 'every device whose account signed out',
    severity: 'critical',
    evidence: 'the device, the names it shows and where it shows them',
    basis:
      'product/friends/specs/friends-gates.feature and the lobby in product/spaces/specs/ubiquitous-language.yml',
    broken: ({ world, views }) =>
      firstOf(views, ({ device, holder, namesShown }) => {
        const guest = memberOn(device, GUEST);
        const foreign = namesShown.filter(
          ({ person, as }) =>
            as !== 'a space' || !maySeeInTheLobby(world.model, guest, person)
        );
        if (holder !== GUEST || foreign.length === 0) return null;
        const kinds = new Set(foreign.map(({ as }) => as));
        return {
          what: `A guest is shown ${[...kinds].toSorted().join(' and ')}`,
          shown: `${device} still shows ${foreign.map(({ person, as }) => `${person} as ${as}`).join(', ')}`,
        };
      }),
  },
  {
    id: 'friends.both-sides-agree',
    domain: 'multiplayer',
    contract:
      'Two people, on every device, are shown the two sides of one relation: friends, a request and its answer, a block, or nothing.',
    scope: 'every pair of people with an account',
    severity: 'critical',
    evidence: 'what each device shows about the other person',
    basis: 'product/friends/specs/friend-request-accept.feature',
    broken: ({ world, views }) =>
      firstOf(world.model.ties, (facts) => {
        const seen = tiesSeen(facts, views);
        return TIES.some((tie) => fits(tie, seen))
          ? null
          : {
              what: `The sides are ${theSides(seen)}`,
              shown: describeTie(facts, seen),
            };
      }),
  },
  {
    id: 'friends.tie-follows-the-choices',
    domain: 'multiplayer',
    contract:
      'Whether two people are friends, asked, declined or blocked follows from what each of them chose, and nothing else.',
    scope: 'every pair of people with an account',
    severity: 'critical',
    evidence: 'what each device shows and what the choices lead to',
    basis: 'product/friends/specs/friend-request-decline-cancel.feature',
    broken: ({ world, views }) =>
      firstOf(world.model.ties, (facts) => {
        const seen = tiesSeen(facts, views);
        const possible = facts.tie.possible().toSorted().join(' or ');
        return facts.tie.possible().some((tie) => fits(tie, seen))
          ? null
          : {
              what: `The sides are ${theSides(seen)} where the choices lead to ${possible}`,
              shown: describeTie(facts, seen),
            };
      }),
  },
  {
    id: 'spaces.viewers-agree-on-who-is-there',
    domain: 'spaces',
    contract:
      'Everyone in a space is shown how many people have it open, and knows each of them.',
    scope: 'every device that shows a space',
    severity: 'high',
    evidence: 'the number a device shows and the people who are there',
    basis: 'product/spaces/specs/space-live-presence.feature',
    broken: ({ world, views }) =>
      firstOf(world.model.spaces, (space) => {
        const visits = visitsTo(space, views);
        const there = whoIsThere(visits);
        return firstOf(visits, ({ view, space: { count, known } }) =>
          count === there.length && there.every((id) => known.includes(id))
            ? null
            : {
                what: wrongPresence(count, there.length),
                shown: `${view.device} shows ${String(count)} and knows [${known.join(', ')}], there are [${there.join(', ')}]`,
              }
        );
      }),
  },
  {
    id: 'spaces.only-members-are-inside',
    domain: 'spaces',
    contract:
      'Only the host and people who joined and did not leave or get removed are inside a space.',
    scope: 'every device that shows a space',
    severity: 'critical',
    evidence: 'the device, its person and the space',
    basis: 'product/spaces/specs/space-links.feature',
    broken: ({ world, views }) =>
      firstOf(world.model.spaces, (space) =>
        firstOf(visitsTo(space, views), ({ view }) => {
          const member = memberOf(view);
          return member !== null && mayBeInside(space, member)
            ? null
            : {
                what: whoGotIn(space, member),
                shown: `${view.device} is inside the space of ${space.host}`,
              };
        })
      ),
  },
  {
    id: 'spaces.stopped-for-everyone',
    domain: 'spaces',
    contract:
      'A space its host stopped is over on every device, and a space nobody stopped is never shown as stopped.',
    scope: 'every device that shows a space',
    severity: 'high',
    evidence: 'the device and the screen it shows',
    basis: 'product/spaces/specs/space-host-leaves.feature',
    broken: ({ world, views }) =>
      firstOf(world.model.spaces, (space) =>
        firstOf(views, ({ device, space: seen }) => {
          if (seen === null || seen.link !== space.link) return null;
          const shown = `${device} shows the space of ${space.host} as ${seen.screen}`;
          if (is(space.status, 'stopped') && isInside(seen))
            return { what: 'A stopped space is still open', shown };
          return is(space.status, 'open') && seen.screen === 'stopped'
            ? { what: 'An open space is called stopped', shown }
            : null;
        })
      ),
  },
  {
    id: 'spaces.only-the-host-may-stop',
    domain: 'spaces',
    contract: 'Stopping a space is offered to its host and to nobody else.',
    scope: 'every device that shows a space',
    severity: 'critical',
    evidence: 'the device and whether it offers to stop the space',
    basis: 'product/spaces/specs/space-host-leaves.feature',
    broken: ({ world, views }) =>
      firstOf(world.model.spaces, (space) =>
        firstOf(visitsTo(space, views), ({ view, space: seen }) => {
          const isHost = memberOf(view) === space.host;
          const mustOffer = isHost && seen.control === CONTROLLING;
          if (seen.mayStop ? isHost : !mustOffer) return null;
          return {
            what: seen.mayStop
              ? 'Somebody else is offered to stop it'
              : 'The host is not offered to stop it',
            shown: `${view.device} in the space of ${space.host}`,
          };
        })
      ),
  },
  {
    id: 'spaces.way-back-leads-to-spaces',
    domain: 'spaces',
    contract:
      'The way back to Spaces on the page of a stopped space leads to Spaces, wherever the person came from.',
    scope: 'every device that shows a stopped space at the end',
    severity: 'medium',
    evidence: 'the device and where the way back led',
    basis: 'product/spaces/specs/ubiquitous-language.yml',
    broken: ({ views }) =>
      firstOf(views, ({ device, wayBackLedTo }) =>
        wayBackLedTo === null || wayBackLedTo === LOBBY
          ? null
          : {
              what: 'It leads to another page',
              shown: `${device} got to ${wayBackLedTo}`,
            }
      ),
  },
  {
    id: 'spaces.one-device-acts-for-a-person',
    domain: 'spaces',
    contract:
      'When a person has a space open on several devices, exactly one of them acts and the others follow. The only device of a person never waits for another one.',
    scope: 'every person who has a space open',
    severity: 'high',
    evidence: 'the devices of that person and whether each of them acts',
    basis: 'product/spaces/specs/space-device-control.feature',
    broken: ({ world, views }) =>
      firstOf(world.model.spaces, (space) => {
        const visits = visitsTo(space, views);
        return firstOf(visits, ({ view: { memberId } }) => {
          const mine = visits.filter(({ view }) => view.memberId === memberId);
          if (mine.length > 1) return oneDeviceActs(mine);
          const [only] = mine;
          return only !== undefined && isOnlyDevice(world.model, mine)
            ? loneDeviceWaits(only)
            : null;
        });
      }),
  },
  {
    id: 'games.players-see-one-game',
    domain: 'gameplay',
    contract:
      'Everyone in a space sees the same game: the same moves, the same turn and the same result. Only a game that is over may be missing for somebody who came later.',
    scope: 'every device that shows a space with a game',
    severity: 'critical',
    evidence: 'the game each device shows',
    basis: 'product/play/specs/game-turns.feature',
    broken: ({ world, views }) =>
      firstOf(world.model.spaces, (space) => {
        const visits = visitsTo(space, views).filter(
          ({ space: seen }) => seen.game !== null
        );
        const showing = visits.filter(({ space: seen }) => hasGame(seen));
        const isMissing =
          showing.length < visits.length &&
          showing.some(({ space: seen }) => !isOver(seen));
        const boards = new Set(showing.map(({ space: seen }) => boardOf(seen)));
        const lines = new Set(showing.map(({ space: seen }) => movesOn(seen)));
        const shown = visits
          .map(({ view, space: seen }) => `${view.device}: ${boardOf(seen)}`)
          .join('; ');
        if (isMissing)
          return { what: 'A running game is missing for somebody', shown };
        if (lines.size > 1) return { what: 'The moves differ', shown };
        return boards.size > 1
          ? { what: 'The turn or the result differs', shown }
          : null;
      }),
  },
  {
    id: 'games.board-follows-the-moves',
    domain: 'gameplay',
    contract:
      'A game holds exactly the allowed moves made in turn, and its result is what those moves, a resignation or a departure decide.',
    scope: 'every game that was started',
    severity: 'critical',
    evidence: 'the game a device shows and the games the moves lead to',
    basis: 'product/play/specs/game-turns.feature',
    broken: ({ world, views }) =>
      firstOf(world.model.spaces, (space) => {
        const facts = space.table.game;
        if (facts === null) return null;
        const possible = facts.progress.possible();
        return firstOf(visitsTo(space, views), ({ view, space: seen }) =>
          possible.some((state) => gameFits(state, facts.game.line, seen))
            ? null
            : {
                what: wrongGame(seen, facts),
                shown: `${view.device} shows ${boardOf(seen)} in ${facts.game.label}, the moves lead to ${possible.join(' or ')}`,
              }
        );
      }),
  },
  {
    id: 'games.finished-games-are-kept',
    domain: 'persistence',
    contract:
      'A game that people finished together is in their history, however soon its space stopped afterwards.',
    scope: 'every space that has stopped',
    severity: 'critical',
    evidence: 'the finished games of the stopped spaces that no history has',
    basis: 'product/play/specs/game-history.feature',
    broken: ({ gamesLost }) =>
      gamesLost.length === 0
        ? null
        : {
            what: 'A finished game is in no history',
            shown: `${gamesLost.length} lost: ${gamesLost.join(', ')}`,
          },
  },
  {
    id: 'app.recovers-from-outages',
    domain: 'recovery',
    contract:
      'Once the connection is back nobody is told that it is missing, and everyone is back in the open space they were in.',
    scope: 'every device in use, once every outage is over',
    severity: 'critical',
    evidence: 'the device, where it was and what it shows',
    basis: 'product/spaces/specs/space-host-leaves.feature',
    broken: ({ world, views }) =>
      firstOf(views, ({ device, connected, space: seen }) => {
        if (!connected)
          return {
            what: 'The connection is still called missing',
            shown: device,
          };
        const space = world.model.devices[device].at;
        const member = memberHere(world.model, device);
        if (space === null || member === null) return null;
        if (!isOwedTheSpace(world, space, member)) return null;
        return seen !== null && seen.link === space.link && isInside(seen)
          ? null
          : {
              what: `Somebody is not back in the space but sees ${seen?.screen ?? 'the lobby'}`,
              shown: `${device} was in the space of ${space.host}`,
            };
      }),
  },
];

export const JOURNEY_INVARIANTS: readonly SystemInvariant<ProductHarness>[] = [
  ...STEP_INVARIANTS,
  ...CLAIMS.map(settledInvariant),
];

export function breachesIn(
  world: JourneyWorld,
  survey: Survey
): ReadonlyMap<string, Breach> {
  const breaches = new Map<string, Breach>();
  for (const { id, broken } of CLAIMS) {
    const breach = broken({ ...survey, world });
    if (breach !== null) breaches.set(id, breach);
  }
  return breaches;
}
