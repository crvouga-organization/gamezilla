import { BrokenContract } from '@pkgs/deterministic-scenario-shared-ts/broken-contract';
import type { SystemInvariant } from '@pkgs/deterministic-scenario-shared-ts/system-definition';
import { deviceView } from '@pkgs/matchmaking-root-harness-ts/devices';
import { assertReplicaAgreement } from '@pkgs/matchmaking-root-harness-ts/facade';
import { unmatchedGroup } from './matchmaking-judge';
import type { MatchmakingRule } from './matchmaking-ledger';
import { waitsOf } from './matchmaking-ledger';
import { PEOPLE, PLACES } from './matchmaking-people';
import type { MatchmakingWorld } from './matchmaking-world';
import { lookAtRecentWaits } from './matchmaking-world';

type Declared = Pick<
  SystemInvariant<MatchmakingWorld>,
  'id' | 'contract' | 'severity' | 'basis' | 'scope' | 'evidence'
>;

const SPECS = 'specs/matchmaking';

const STEP = {
  timing: 'step',
  domain: 'matchmaking',
  guarantee: 'safety',
  needs: ['virtualTime'],
  trust: 'proven',
} as const;

const SETTLED = {
  timing: 'settled',
  domain: 'matchmaking',
  needs: ['virtualTime'],
  trust: 'proven',
} as const;

function judged(
  rule: MatchmakingRule,
  declared: Declared
): SystemInvariant<MatchmakingWorld> {
  return {
    ...STEP,
    ...declared,
    check: async ({ surface }) => {
      await lookAtRecentWaits(surface);
      const evidence = surface.ledger.broken.get(rule);
      if (evidence !== undefined)
        throw new BrokenContract(declared.contract, evidence);
    },
  };
}

const MATCHES: readonly SystemInvariant<MatchmakingWorld>[] = [
  judged('match-is-final', {
    id: 'matchmaking.match-is-final',
    contract:
      'A match keeps its identity and its people, and uses each wait once.',
    scope: 'every wait that was seen matched',
    severity: 'critical',
    evidence: 'the match first seen and what the wait shows now',
    basis: `${SPECS}/lasting-outcomes.feature`,
  }),
  judged('match-is-complete', {
    id: 'matchmaking.match-is-complete',
    contract:
      'Everybody in a match sees the same match, with as many different people as each of them asked for.',
    scope: 'every new match',
    severity: 'critical',
    evidence: 'the waits that share the match and what each one shows',
    basis: `${SPECS}/complete-groups.feature`,
  }),
  judged('people-accept', {
    id: 'matchmaking.matched-people-accept-each-other',
    contract:
      'Two people are matched only when each is within the range of the other at that moment.',
    scope: 'every pair in a new match',
    severity: 'high',
    evidence: 'the two waits',
    basis: `${SPECS}/being-matched.feature`,
  }),
  judged('restricted-never-match', {
    id: 'matchmaking.restricted-people-never-match',
    contract: 'People who cannot be matched together never form a new match.',
    scope: 'every pair in a new match',
    severity: 'critical',
    evidence: 'the two people',
    basis: `${SPECS}/pair-restrictions.feature`,
  }),
  judged('pools-never-mix', {
    id: 'matchmaking.pools-never-mix',
    contract:
      'People who wait in different pools or for different group sizes are never matched.',
    scope: 'every pair in a new match',
    severity: 'high',
    evidence: 'the two waits',
    basis: `${SPECS}/availability-and-details.feature`,
  }),
  judged('earlier-go-first', {
    id: 'matchmaking.earlier-waits-go-first',
    contract:
      'A pair is not matched past an earlier wait that one of them could have been matched with.',
    scope: 'pairs formed while nothing else happens',
    severity: 'medium',
    evidence: 'the pair and the wait that was passed over',
    basis: `${SPECS}/competing-waits.feature`,
  }),
];

const WAITS: readonly SystemInvariant<MatchmakingWorld>[] = [
  judged('only-the-owner-acts', {
    id: 'matchmaking.only-the-owner-acts',
    contract: 'Only the person waiting can stop or change that wait.',
    scope: 'every request to stop or change a wait of somebody else',
    severity: 'critical',
    evidence: 'the person who asked and the wait',
    basis: `${SPECS}/search-identity.feature`,
  }),
  judged('owner-keeps-control', {
    id: 'matchmaking.owner-keeps-control',
    contract:
      'An available person can start a wait, and can stop or change it until they are matched.',
    scope: 'every request of an available person about their own wait',
    severity: 'high',
    evidence: 'the person or wait that was refused',
    basis: `${SPECS}/waiting-for-a-match.feature`,
  }),
  judged('unavailable-never-wait', {
    id: 'matchmaking.unavailable-people-never-wait',
    contract: 'A person who is unavailable cannot start a wait.',
    scope: 'every request to wait',
    severity: 'high',
    evidence: 'the person and the wait they were given',
    basis: `${SPECS}/lasting-outcomes.feature`,
  }),
  judged('repeats-keep-answers', {
    id: 'matchmaking.repeated-request-keeps-its-answer',
    contract:
      'A request that arrives again gets its earlier answer and changes nothing.',
    scope: 'every request to wait, stop or change a range, on any server',
    severity: 'critical',
    evidence: 'the two answers',
    basis: `${SPECS}/search-identity.feature`,
  }),
  judged('waits-are-private', {
    id: 'matchmaking.waits-are-private',
    contract: 'Nobody but its owner can look at a wait.',
    scope: 'the latest waits of everybody, asked for by somebody else',
    severity: 'high',
    evidence: 'the wait that was shown',
    basis: `${SPECS}/availability-and-details.feature`,
  }),
  judged('ended-stays-ended', {
    id: 'matchmaking.ended-wait-stays-ended',
    contract:
      'A wait that was stopped, or ended because its person became unavailable, never waits or matches again.',
    scope: 'every wait that ended without a match',
    severity: 'critical',
    evidence: 'the wait and what happened after its end',
    basis: `${SPECS}/competing-waits.feature`,
  }),
  judged('accepted-is-kept', {
    id: 'matchmaking.accepted-wait-is-kept',
    contract:
      'An accepted wait keeps waiting until it is matched, stopped, or its person becomes unavailable.',
    scope: 'every open wait, offline devices and server failures included',
    severity: 'critical',
    evidence: 'the wait that disappeared',
    basis: `${SPECS}/lasting-outcomes.feature`,
  }),
  judged('one-wait-per-person', {
    id: 'matchmaking.one-wait-per-person',
    contract:
      'A person waits for one match at a time, and every device sees that wait.',
    scope: 'the open waits and the current wait of each person',
    severity: 'high',
    evidence: 'the owners of the open waits, or the two waits that differ',
    basis: `${SPECS}/waiting-for-a-match.feature`,
  }),
  {
    ...judged('storage-holds-open-waits', {
      id: 'matchmaking.storage-holds-only-open-waits',
      contract:
        'Storage keeps exactly the accepted waits that are still open, and no other.',
      scope: 'all stored searches',
      severity: 'high',
      evidence: 'the waits stored as open and those that are open',
      basis: `${SPECS}/competing-waits.feature`,
    }),
    domain: 'persistence',
    guarantee: 'transaction',
  },
  {
    ...STEP,
    id: 'matchmaking.offline-device-keeps-its-view',
    contract:
      'A device that lost its connection keeps showing the last wait it knew.',
    scope: 'every device that is offline',
    severity: 'medium',
    evidence: 'the device, what it showed and what it shows',
    basis: `${SPECS}/waits-after-time-away.feature`,
    check: ({ surface: { matchmaking, lastViews } }) => {
      for (const person of PEOPLE)
        for (const place of PLACES) {
          const known = lastViews.get(`${person} ${place}`);
          if (known === undefined) continue;
          const shown = JSON.stringify(
            deviceView(matchmaking, { person, place })
          );
          if (shown !== known)
            throw new BrokenContract(
              'an offline device changed what it shows',
              `${person}'s ${place} showed ${known}, now ${shown}`
            );
        }
    },
  },
];

const RECOVERY: readonly SystemInvariant<MatchmakingWorld>[] = [
  {
    ...SETTLED,
    id: 'matchmaking.replicas-agree',
    contract: 'Every server gives the same answer about every wait.',
    guarantee: 'safety',
    scope: 'every wait and every person, asked on every server',
    severity: 'high',
    evidence: 'the server and the wait it disagrees about',
    basis: `${SPECS}/search-identity.feature`,
    check: ({ surface: { matchmaking } }) =>
      assertReplicaAgreement(matchmaking),
  },
  {
    ...SETTLED,
    id: 'matchmaking.returning-devices-show-the-outcome',
    contract:
      'A device that is back online shows the current wait of its person and how it turned out.',
    domain: 'recovery',
    guarantee: 'recovery',
    scope: 'every device, once it is connected again',
    severity: 'high',
    evidence: 'the device, what it shows and what happened',
    basis: `${SPECS}/waits-after-time-away.feature`,
    check: ({ surface: { matchmaking, ledger } }) => {
      for (const { ownerId, view } of [...matchmaking.devices.values()].map(
        (device) => ({ ownerId: device.ownerId, view: device.view() })
      )) {
        const latest = waitsOf(ledger, ownerId).at(-1);
        const expected = [
          latest?.wait.id ?? 'nothing',
          latest?.match?.id ?? (latest?.end === null ? 'waiting' : 'nothing'),
        ];
        const shown = [
          view?.participantId ?? 'nothing',
          view?.result?.status === 'matched'
            ? view.result.matchId
            : (view?.result?.status ?? 'nothing'),
        ];
        if (shown.join() !== expected.join())
          throw new BrokenContract(
            'a connected device shows something else than what happened',
            `${ownerId} sees ${shown.join(' ')}, not ${expected.join(' ')}`
          );
      }
    },
  },
  {
    ...SETTLED,
    id: 'matchmaking.compatible-people-get-matched',
    contract:
      'Once pairing runs undisturbed, no complete group of people who accept each other is left waiting.',
    guarantee: 'liveness',
    scope: 'every open wait after recovery',
    severity: 'high',
    evidence: 'two waits that could have been matched',
    basis: `${SPECS}/being-matched.feature`,
    check: ({ surface: { ledger, matchmaking } }) => {
      const left = unmatchedGroup(ledger, matchmaking.ports.clock.now());
      if (left !== null)
        throw new BrokenContract('compatible people are left waiting', left);
    },
  },
];

export const MATCHMAKING_INVARIANTS: readonly SystemInvariant<MatchmakingWorld>[] =
  [...MATCHES, ...WAITS, ...RECOVERY];
