import { expect, test } from 'bun:test';
import { decideLimit } from '@platform/policy-shared/decision';
import { resolveSubject } from '@platform/policy-shared/resolve';
import {
  CASE_NOW_MS,
  capabilityOf,
  countInput,
  DMN_INPUT,
  factsOf,
  paymentsOfferedOf,
  personOf,
  spacePresenceOf,
} from '@product/permissions-shared/people';
import { LIMIT } from '@product/permissions-shared/permission-catalog';
import {
  decideUnfinishedGames,
  requireUnfinishedGamesInMutation,
  unfinishedGamesOffer,
} from '@product/permissions-shared/unfinished-games-permission';
import {
  refusal,
  snapshotPolicy,
  snapshotWorld,
} from './mutation-snapshot-fixture';

for (const person of [
  'guest',
  'account without a subscription',
  'subscriber',
] as const) {
  test(
    person + ' sees the same unfinished game limit that the mutation enforces',
    async () => {
      const policy = snapshotPolicy([]);
      const { db, env } = await snapshotWorld({
        person,
        payments: true,
        atMs: CASE_NOW_MS,
        policy,
      });
      try {
        const facts = factsOf(
          { [DMN_INPUT.who]: person, [DMN_INPUT.payments]: 'yes' },
          CASE_NOW_MS
        );
        const subject = resolveSubject(policy, facts);
        for (const multiplayer of [0, 1, 2]) {
          for (const gameSessions of [0, 1, 2]) {
            const decision = decideUnfinishedGames(
              decideLimit(
                policy,
                subject,
                LIMIT.unfinishedMultiplayerGames,
                multiplayer
              ),
              gameSessions
            );
            const outcome = await refusal(() =>
              requireUnfinishedGamesInMutation(
                { tx: db, env },
                { multiplayer, gameSessions }
              )
            );
            verifyOutcome(multiplayer, gameSessions, decision, outcome);
          }
        }
      } finally {
        await db.disconnect();
      }
    }
  );
}
test('invalid session counts cannot make room for another game', () => {
  for (const count of [-1, 0.1, Number.NaN, Infinity])
    expect(
      decideUnfinishedGames({ allowed: true, policyVersion: 'current' }, count)
        .allowed
    ).toBe(false);
});

function verifyOutcome(
  multiplayer: number,
  gameSessions: number,
  decision: ReturnType<typeof decideUnfinishedGames>,
  outcome: unknown
) {
  const expected =
    multiplayer > 0 ? 'limit_reached' : gameSessions > 0 ? 'restricted' : null;
  expect(decision.allowed).toBe(expected === null);
  expect(decision.reason ?? null).toBe(expected);
  expect(unfinishedGamesOffer(decision)).toBe(
    multiplayer > 0
      ? 'return to their matched game'
      : gameSessions > 0
        ? 'return to the game session'
        : 'seek an opponent'
  );
  if (expected === null) expect(outcome).toBeNull();
  else
    expect(outcome).toMatchObject({
      code: expected,
      meta: { decision },
    });
}

test('decision fixtures never silently coerce unsupported identities, roles or balances', () => {
  const row = {
    [DMN_INPUT.who]: 'guest',
    [DMN_INPUT.place]: 'joined',
    [DMN_INPUT.capability]: 'start another matched game',
    [DMN_INPUT.matchedToday]: 0,
  };
  expect(personOf(row)).toBe('guest');
  expect(capabilityOf(row)).toBe('start another matched game');
  expect(spacePresenceOf(row)).toBe('guest');
  expect(spacePresenceOf({ [DMN_INPUT.place]: 'not in it' })).toBeNull();
  expect(spacePresenceOf({ [DMN_INPUT.place]: 'host' })).toBe('host');
  expect(paymentsOfferedOf(row)).toBe(true);
  expect(paymentsOfferedOf({ [DMN_INPUT.payments]: 'no' })).toBe(false);
  expect(countInput(row, DMN_INPUT.matchedToday)).toBe(0);
  expect(() => personOf({ [DMN_INPUT.who]: 'owner' })).toThrow(
    'unknown person'
  );
  expect(() => capabilityOf({})).toThrow('case has no');
  expect(() => spacePresenceOf({ [DMN_INPUT.place]: 'admin' })).toThrow(
    'unknown place'
  );
  expect(() => paymentsOfferedOf({ [DMN_INPUT.payments]: 'maybe' })).toThrow(
    'unknown payments'
  );
  for (const n of ['1', -1, 1.5, NaN])
    expect(() => countInput({ held: n }, 'held')).toThrow('count');
});
