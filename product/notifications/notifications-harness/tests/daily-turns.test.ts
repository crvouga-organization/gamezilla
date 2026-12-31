import { expect, test } from 'bun:test';
import sql from '@platform/sql-shared/sql';
import { inboxListSql } from '@product/notifications-shared/notifications-queries';
import { inPushWorld, MINUTE_MS, reached } from './push-world';

const HOUR = 60 * MINUTE_MS;
function turn(id: string, revision: number, reminder = false) {
  return {
    source: { namespace: 'game-session', type: 'multiplayer-turn', id },
    payload: { gameId: id, revision, reminder },
    resurface: true,
    urgent: reminder,
  };
}

test('Your turn keeps active daily games, even read or archived, across game types', () =>
  inPushWorld(async (world) => {
    await world.raise('bob', turn('first', 1));
    await world.db.run(
      sql`UPDATE notifications SET archived_at = created_at, read_at = created_at`
    );
    await world.raise('bob', {
      ...turn('urgent', 2),
      presentation: {
        title: 'Your turn in Connect Four',
        deepLink: { path: '/connect-four/multiplayer' },
      },
      priority: 20,
    });
    await world.raise('carol', turn('theirs', 1));
    await world.raise('bob');
    await world.raise('bob', turn('over', 1));
    await world.db.run(
      sql`UPDATE notifications SET active = FALSE WHERE source_id = 'over'`
    );
    const rows = await world.db.query(inboxListSql('bob', 'turns'));
    expect(rows.map((row) => row.source_id)).toEqual(['urgent', 'first']);
    expect(rows.map((row) => row.deep_link_path)).toEqual([
      '/connect-four/multiplayer',
      '/chess/multiplayer',
    ]);
  }));

for (const flavour of ['sqlite', 'postgres'] as const) {
  test(`one push for a daily turn across devices, retries and the low-time reminder (${flavour})`, () =>
    inPushWorld(async (world) => {
      await (await world.on('bob', 'laptop')).turnOn();
      world.clock.advance(1000);
      await (await world.on('bob', 'phone')).turnOn();
      await world.raise('bob', turn('one', 1));
      const first = await world.deliver(MINUTE_MS);
      expect(reached(first)).toEqual(['phone']);
      expect(first.pushes[0]?.message.path).toBe('/chess/multiplayer');
      await world.raise('bob', turn('one', 1, true));
      expect(reached(await world.deliver())).toEqual([]);
      expect(world.requests()).toBe(1);
      world.clock.advance(HOUR);
      await world.raise('bob', turn('one', 3));
      expect(reached(await world.deliver(MINUTE_MS))).toEqual(['phone']);
    }, flavour));
}

test('an ambiguous network failure cannot ring twice for the same turn', () =>
  inPushWorld(async (world) => {
    await (await world.on('bob', 'phone')).turnOn();
    world.answerNext('failed');
    await world.raise('bob', turn('one', 1));
    expect(reached(await world.deliver(MINUTE_MS))).toEqual([]);
    expect(reached(await world.deliver(MINUTE_MS))).toEqual([]);
    expect(world.requests()).toBe(1);
  }));

test('night defers a push until 8 am local time and rechecks that the move still waits', () =>
  inPushWorld(async (world) => {
    const phone = await world.on('bob', 'phone');
    await phone.turnOn();
    await phone.quiet('America/Phoenix');
    expect(await phone.setup()).toMatchObject({ quietZone: 'America/Phoenix' });
    await world.raise('bob', turn('still', 1));
    await world.raise('bob', turn('moved', 2));
    expect(reached(await world.deliver(MINUTE_MS))).toEqual([]);
    await world.db.run(
      sql`UPDATE notifications SET active = FALSE WHERE source_id = 'moved'`
    );
    expect(
      reached(await world.deliver(5 * HOUR + 29 * MINUTE_MS - 124))
    ).toEqual([]);
    const morning = await world.deliver(1);
    expect(reached(morning)).toEqual(['phone']);
    expect(morning.pushes[0]?.about).toContain('still');
    expect(morning.pushes[0]?.keptForMs).toBe(14 * HOUR);
  }));

test('a game mute survives the next turn and only its recipient can change it', () =>
  inPushWorld(async (world) => {
    const bob = await world.on('bob', 'phone');
    const carol = await world.on('carol', 'other');
    await bob.turnOn();
    const notice = await world.raise('bob', turn('one', 1));
    await bob.mute(notice.id, true);
    await expect(carol.mute(notice.id, false)).rejects.toThrow();
    expect(reached(await world.deliver(MINUTE_MS))).toEqual([]);
    await world.raise('bob', turn('one', 3));
    await world.raise('bob', turn('two', 1));
    expect((await world.deliver(MINUTE_MS)).pushes.map((p) => p.about)).toEqual(
      ['game-session:multiplayer-turn:two:bob']
    );
    await bob.mute(notice.id, false);
    await world.raise('bob', turn('one', 5));
    expect(reached(await world.deliver(MINUTE_MS))).toEqual(['phone']);
  }));

test('a visible board cancels its turn on every device, never a later turn', () =>
  inPushWorld(async (world) => {
    const phone = await world.on('bob', 'phone');
    await phone.turnOn();
    const laptop = await world.on('bob', 'laptop');
    const first = await world.raise('bob', turn('one', 1));
    await laptop.see(first.id, first.createdAt);
    expect(reached(await world.deliver(MINUTE_MS))).toEqual([]);
    expect(world.requests()).toBe(0);
    await world.raise('bob', turn('one', 3));
    await laptop.see(first.id, first.createdAt);
    expect(reached(await world.deliver(MINUTE_MS))).toEqual(['phone']);
  }));

test('turning off everywhere cancels queued turns without changing another account', () =>
  inPushWorld(async (world) => {
    const phone = await world.on('bob', 'phone');
    const laptop = await world.on('bob', 'laptop');
    await phone.turnOn();
    await laptop.turnOn();
    await (await world.on('carol', 'tablet')).turnOn();
    expect((await phone.setup()).otherDevices).toBe(true);
    await world.raise('bob', turn('one', 1));
    await world.raise('carol', turn('two', 3));
    await phone.turnOff(true);
    expect((await laptop.setup()).turnedOn).toBe(false);
    expect((await phone.setup()).turnedOn).toBe(false);
    expect(reached(await world.deliver(MINUTE_MS))).toEqual(['tablet']);
  }));

test('quiet hours changed during the grace minute take effect before delivery', () =>
  inPushWorld(async (world) => {
    const phone = await world.on('bob', 'phone');
    await phone.turnOn();
    await world.raise('bob', turn('one', 1));
    await phone.quiet('America/Phoenix');
    await world.deliver(MINUTE_MS);
    expect(world.requests()).toBe(0);
    await phone.quiet(null);
    await world.raise('bob', turn('one', 3));
    expect(reached(await world.deliver(MINUTE_MS))).toEqual(['phone']);
  }));
