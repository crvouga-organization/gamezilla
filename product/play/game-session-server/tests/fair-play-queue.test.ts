import { afterEach, beforeEach, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import {
  createEmulatesPostgresTestClient,
  type EmulatesPostgresTestClientBundle,
} from '@platform/db-schema-postgres-server/emulates-postgres-test-client';
import { reconcilePostgresSchema } from '@platform/db-schema-postgres-shared/reconcile-postgres-schema';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import sql from '@platform/sql-shared/sql';
import { looksEvenlyTimed } from '@product/fair-play-server/even-timing';
import { fairPlayQueue } from '@product/fair-play-server/fair-play-queue';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';

const NOW = new Date('2026-12-30T12:00:00.000Z');
const DAY_MS = 86_400_000;
const EVEN = { medianMs: 6_000, spreadPermille: 90, quickPermille: 0 };
const UNEVEN = { medianMs: 6_000, spreadPermille: 620, quickPermille: 210 };

const held: { postgres?: EmulatesPostgresTestClientBundle } = {};
const db = () => present(held.postgres, 'the database of this test').sqlClient;

beforeEach(async () => {
  held.postgres = await createEmulatesPostgresTestClient();
  await reconcilePostgresSchema(
    db(),
    registerTables([...MULTIPLAYER_TABLES]),
    db().dbScope
  );
});

afterEach(async () => {
  await held.postgres?.close();
});

const daysAgo = (days: number) =>
  new Date(NOW.getTime() - days * DAY_MS).toISOString();

async function report(
  reporter: string,
  subject: string | null,
  game: string,
  days = 1
): Promise<void> {
  await db().run(sql`INSERT INTO chess_multiplayer_reports
    (id, game_id, reporter_id, subject_id, created_at, updated_at)
    VALUES (${`${reporter}:${game}:${subject}`}, ${game}, ${reporter}, ${subject}, ${daysAgo(days)}, ${daysAgo(days)})`);
}

async function timed(
  person: string | null,
  game: string,
  times: typeof EVEN,
  days = 1
): Promise<void> {
  await db().run(sql`INSERT INTO chess_multiplayer_thinking_times
    (id, game_id, owner_id, side, turns, median_ms, spread_permille, quick_permille, created_at, updated_at)
    VALUES (${`${game}:white`}, ${game}, ${person}, ${'white'}, ${30}, ${times.medianMs},
      ${times.spreadPermille}, ${times.quickPermille}, ${daysAgo(days)}, ${daysAgo(days)})`);
}

const queue = () => fairPlayQueue(db(), NOW);

test('nobody is listed while there is nothing to look at', async () => {
  expect(await queue()).toEqual([]);
});

test('the person most people reported comes first, however often one person reports', async () => {
  for (const game of ['a1', 'a2', 'a3']) await report('ann', 'bea', game);
  await report('ann', 'cal', 'c1', 3);
  await report('dee', 'cal', 'c2', 2);

  expect(await queue()).toEqual([
    {
      person: 'cal',
      reporters: 2,
      last_reported_at: daysAgo(2),
      even_matches: 0,
      measured_matches: 0,
      matches: ['c1', 'c2'],
    },
    {
      person: 'bea',
      reporters: 1,
      last_reported_at: daysAgo(1),
      even_matches: 0,
      measured_matches: 0,
      matches: ['a1', 'a2', 'a3'],
    },
  ]);
});

test('three evenly timed matches list a person nobody reported, and two do not', async () => {
  for (const game of ['e1', 'e2', 'e3']) await timed('eve', game, EVEN);
  await timed('eve', 'e4', UNEVEN);
  for (const game of ['f1', 'f2']) await timed('fay', game, EVEN);

  expect(await queue()).toEqual([
    {
      person: 'eve',
      reporters: 0,
      last_reported_at: null,
      even_matches: 3,
      measured_matches: 4,
      matches: ['e1', 'e2', 'e3'],
    },
  ]);
});

test('a report shows the timing of the person even when it is ordinary', async () => {
  await report('ann', 'fay', 'f1');
  await timed('fay', 'f1', UNEVEN);
  await timed('fay', 'f2', EVEN);

  expect(await queue()).toMatchObject([
    {
      person: 'fay',
      even_matches: 1,
      measured_matches: 2,
      matches: ['f1', 'f2'],
    },
  ]);
});

test('only the latest twenty matches count', async () => {
  for (const game of ['old1', 'old2', 'old3'])
    await timed('eve', game, EVEN, 9);
  for (let index = 0; index < 20; index++)
    await timed('eve', `new${index}`, UNEVEN, 1);

  expect(await queue()).toEqual([]);
});

test('evidence older than ninety days and erased people are left out', async () => {
  await report('ann', 'bea', 'a1', 91);
  await report('ann', null, 'a2');
  for (const game of ['e1', 'e2', 'e3']) await timed('eve', game, EVEN, 91);
  for (const game of ['n1', 'n2', 'n3']) await timed(null, game, EVEN);

  expect(await queue()).toEqual([]);
});

test.each([
  { medianMs: 2_000, spreadPermille: 250, quickPermille: 50 },
  { medianMs: 1_999, spreadPermille: 250, quickPermille: 50 },
  { medianMs: 2_000, spreadPermille: 251, quickPermille: 50 },
  { medianMs: 2_000, spreadPermille: 250, quickPermille: 51 },
])('the queue and the rule agree on %p', async (times) => {
  for (const game of ['g1', 'g2', 'g3']) await timed('gus', game, times);

  expect((await queue()).length === 1).toBe(looksEvenlyTimed(times));
});

test('the list stops at fifty people, and the most widely reported stay on it', async () => {
  for (let person = 0; person < 50; person++)
    await report('alice', `person-${String(person).padStart(2, '0')}`, 'one');
  await report('alice', 'widely-reported', 'two');
  await report('carol', 'widely-reported', 'two');
  const queue = await fairPlayQueue(db(), NOW);
  expect(queue).toHaveLength(50);
  expect(queue[0]?.person).toBe('widely-reported');
  expect(queue.at(-1)?.person).toBe('person-48');
});
