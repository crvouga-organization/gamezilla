import { expect, test } from 'bun:test';
import sql from '@platform/sql-shared/sql';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';
import { MemberLeft } from '@product/spaces-shared/space-log-messages';
import { spaceSeatMemberIds } from '@product/spaces-shared/space-members-messages';
import { GUESTS, HOST, SPACE_TOPIC } from '../src/space-people';
import {
  look,
  openSpaceWorld,
  PRODUCTION_PARTS,
  type SpaceWorld,
} from '../src/space-world';

const [bob, carol] = GUESTS;
const MINUTE = 60_000;

async function inSpace(
  run: (world: SpaceWorld, attempts: string[]) => Promise<void>
) {
  const session = await virtualTimeRuntime({
    startTime: 1_700_000_000_000,
  }).open('room delivery');
  const attempts: string[] = [];
  try {
    const world = await openSpaceWorld(
      session,
      { guests: GUESTS, foundingWaits: false, firstRoundInMs: MINUTE },
      {
        ...PRODUCTION_PARTS,
        register: (registry, rooms) =>
          PRODUCTION_PARTS.register(registry, {
            ...rooms,
            sendAndDisconnect: (topic, id, command, identity) => {
              attempts.push(id);
              return rooms.sendAndDisconnect(topic, id, command, identity);
            },
          }),
      }
    );
    await look(world);
    expect([HOST, bob, carol].every(world.phones.isConnected)).toBe(true);
    await run(world, attempts);
  } finally {
    await session.dispose();
  }
}

function departures({ node }: SpaceWorld) {
  return node
    .exportTopic(SPACE_TOPIC)
    ?.entries.flatMap(({ event }) =>
      MemberLeft.is(event) ? [event.payload.memberId] : []
    );
}

function deliveries({ db }: SpaceWorld) {
  return db.query(sql<{ save: string; processed_at: string | null }>`
    SELECT e.causation_id AS save, d.processed_at
    FROM outbox_events e LEFT JOIN outbox_deliveries d ON d.event_id = e.id
    WHERE e.type LIKE 'space.membership/%'
    ORDER BY e.causation_id
  `);
}

test('delivery closes only the departing member’s connection until the host stops the space', async () => {
  await inSpace(async (world) => {
    const { server, changes, phones, calls } = world;
    calls.expect({ kind: 'arrives late', ms: 800 });
    await server.save(bob, [{ person: bob, deed: 'left', run: changes.leave }]);
    await look(world);
    expect(calls.late()).toBe(1);
    expect(phones.isConnected(bob)).toBe(true);
    await world.session.advanceTime(800);
    await look(world);
    expect(phones.isConnected(bob)).toBe(false);
    expect(phones.isConnected(carol)).toBe(true);
    expect(phones.isConnected(HOST)).toBe(true);
    await server.save(HOST, [
      { person: HOST, deed: 'stopped the space', run: changes.leave },
    ]);
    await look(world);
    expect(phones.isConnected(HOST)).toBe(false);
    expect(phones.isConnected(carol)).toBe(false);
  });
});

test('a lost answer retries the same removal without announcing it again, and a stopped worker’s change also drains', async () => {
  await inSpace(async (world, attempts) => {
    const { server, changes, phones, calls, session, node } = world;
    calls.expect({ kind: 'loses its answer' });
    const removed = await server.save(HOST, [
      {
        person: bob,
        deed: 'was removed',
        run: (ctx) => changes.remove(ctx, bob),
      },
    ]);
    await look(world);
    expect(phones.isConnected(bob)).toBe(false);
    expect(phones.isConnected(carol)).toBe(true);
    expect(departures(world)).toEqual([bob]);
    server.stopAfterSaving();
    const left = await server.save(carol, [
      { person: carol, deed: 'left', run: changes.leave },
    ]);
    await look(world);
    expect(attempts).toHaveLength(1);
    const queued = await deliveries(world);
    expect(queued.filter((row) => row.processed_at === null)).toEqual([
      { save: removed, processed_at: null },
      { save: left, processed_at: null },
    ]);
    calls.closeFor(MINUTE * 2);
    await session.advanceTime(MINUTE);
    await look(world);
    expect(departures(world)).toEqual([bob]);
    calls.calm();
    await session.advanceTime(MINUTE * 5);
    await look(world);
    const done = await deliveries(world);
    expect(done.map(({ save }) => save)).toEqual(
      queued.map(({ save }) => save)
    );
    for (const row of done) expect(row.processed_at).not.toBeNull();
    expect(attempts.filter((id) => id === attempts[0]).length).toBeGreaterThan(
      1
    );
    expect(departures(world)).toEqual([bob, carol]);
    expect(spaceSeatMemberIds(await node.services.read(SPACE_TOPIC))).toEqual([
      HOST,
    ]);
    const completed = [...attempts];
    await session.advanceTime(MINUTE * 2);
    await look(world);
    expect(attempts).toEqual(completed);
    expect(await deliveries(world)).toEqual(done);
    expect(departures(world)).toEqual([bob, carol]);
  });
});
