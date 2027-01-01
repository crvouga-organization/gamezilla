import { describe, expect, test } from 'bun:test';
import {
  createMessageNamespace,
  isPlainRecord,
} from '@platform/message-shared/message';
import { CancelScheduleEffect } from '@platform/room-shared/builtin';
import {
  confirmed,
  movesIn,
  Played,
  play,
  playInTurn,
  savedLog,
  TOPIC,
  turns,
  turnsFor,
  twoPhones,
} from './turns';

const Bell = createMessageNamespace('turns')('bell', isPlainRecord);

const saved = async (world: Parameters<typeof savedLog>[0]) =>
  (await savedLog(world)).length;

describe('moves of two phones are saved in groups', () => {
  test('forty moves cost two rows and the 121st held move flushes the group', async () => {
    const { world, bob, phones } = await twoPhones();
    await playInTurn(world, phones, 40);
    expect(phones.map(confirmed)).toEqual([40, 40]);
    expect(world.kv.rowsWritten).toBe(1);
    await world.leave(bob);
    expect(await saved(world)).toBe(40);
    expect(world.kv.rowsWritten).toBe(2);
    expect(world.failures).toEqual([]);

    const longMatch = await twoPhones();
    await playInTurn(longMatch.world, longMatch.phones, 121);
    expect(await saved(longMatch.world)).toBe(1);
    expect(longMatch.world.kv.rowsWritten).toBe(1);
    await play(longMatch.world, longMatch.bob);
    expect(await saved(longMatch.world)).toBe(122);
    expect(longMatch.world.kv.rowsWritten).toBe(2);
    expect(longMatch.world.failures).toEqual([]);
  });

  test('a room that sleeps between the moves goes on and saves no more often', async () => {
    const { world, phones } = await twoPhones();
    for (let round = 0; round < 10; round += 1) {
      await playInTurn(world, phones, 2);
      expect(await world.sleep()).toBe(true);
    }
    expect(phones.map(confirmed)).toEqual([20, 20]);
    expect(world.kv.rowsWritten).toBe(1);
    expect(world.failures).toEqual([]);
  });

  test('the move that ends the game is saved at once, with every move that waited', async () => {
    const { world, alice, phones } = await twoPhones();
    await playInTurn(world, phones, 6);
    expect(await saved(world)).toBe(1);
    await play(world, alice, { ends: true });
    expect(await saved(world)).toBe(7);
    expect(world.kv.rowsWritten).toBe(2);
  });
});

test('a move that only calls a timer off waits like any other', async () => {
  const { world, phones } = await twoPhones({
    decide(state, command, identity) {
      const decided = turns.decide(state, command, identity);
      const effects = [CancelScheduleEffect({ id: 'nobody-waits' })];
      return decided.ok ? { ...decided, effects } : decided;
    },
  });
  await playInTurn(world, phones, 7);
  expect(await saved(world)).toBe(1);
  expect(world.failures).toEqual([]);
});

describe('every move is saved at once', () => {
  test('that only some may see, or that sets something off', async () => {
    const rung: number[] = [];
    const { world, alice, bob, phones } = await twoPhones({
      audience: (event) =>
        Played.is(event) && event.payload.at === 3 ? ['alice'] : null,
      decide(state, command, identity) {
        const decided = turns.decide(state, command, identity);
        return decided.ok && movesIn(state) === 5
          ? { ...decided, effects: [Bell({})] }
          : decided;
      },
      effects: {
        handlers: [
          {
            apply: async (effect) => {
              rung.push(await saved(world));
              return Bell.is(effect);
            },
          },
        ],
      },
    });
    await playInTurn(world, phones, 3);
    expect(await saved(world)).toBe(1);
    await play(world, bob);
    expect(await saved(world)).toBe(4);
    await playInTurn(world, [alice, alice], 2);
    expect(rung).toEqual([6]);
    expect(world.failures).toEqual([]);
  });

  test('that is too long for the note of a connection', async () => {
    const { world, alice, phones } = await twoPhones();
    const long = { note: 'x'.repeat(5_000) };
    for (let move = 0; move < 9; move += 1) {
      await play(world, phones[move % 2 === 0 ? 0 : 1], long);
      await world.sleep();
    }
    expect(phones.map(confirmed)).toEqual([9, 9]);
    const before = world.kv.rowsWritten;
    expect(before).toBeLessThan(9);
    for (let move = 0; move < 3; move += 1)
      await play(world, alice, { note: 'x'.repeat(13_000) });
    expect(await saved(world)).toBe(12);
    expect(world.failures).toEqual([]);
  });
});

describe('every move is saved at once as long as not everybody keeps it', () => {
  test('while only one person is there', async () => {
    const { world, alice, bob } = await twoPhones();
    await world.leave(bob);
    world.kv.rowsWritten = 0;
    for (let move = 1; move <= 5; move += 1) {
      await play(world, alice);
      expect(await saved(world)).toBe(move);
    }
    expect(world.kv.rowsWritten).toBe(5);
  });

  test('of a game with a single player, or while a player is missing', async () => {
    for (const keepers of [['alice'], ['alice', 'bob', 'carol']]) {
      const { world, phones } = await twoPhones({
        groupedSaves: { mayWait: () => true, keepers: () => keepers },
      });
      await playInTurn(world, phones, 4);
      expect(await saved(world)).toBe(4);
      expect(world.failures).toEqual([]);
    }
  });

  test('while an app that does not keep moves is there', async () => {
    const { world, alice, bob, phones } = await twoPhones();
    await world.leave(bob);
    bob.link.isOldApp = true;
    await world.reconnect(bob);
    for (let move = 1; move <= 4; move += 1) {
      await play(world, move % 2 === 0 ? bob : alice);
      expect(await saved(world)).toBe(move);
    }
    expect(phones.map(confirmed)).toEqual([4, 4]);
  });
});

describe('every move that waited is saved', () => {
  test('when somebody asks the room, when its alarm rings and when a line breaks', async () => {
    const { world, alice, phones } = await twoPhones();
    await playInTurn(world, phones, 3);
    expect(await saved(world)).toBe(1);
    await world.serve({ operation: 'read' });
    expect(await saved(world)).toBe(3);
    await playInTurn(world, phones, 3);
    expect(await saved(world)).toBe(4);
    await world.ring();
    expect(await saved(world)).toBe(6);
    await playInTurn(world, phones, 3);
    expect(await saved(world)).toBe(7);
    await world.breakLine(alice);
    expect(await saved(world)).toBe(9);
  });
});

describe('a player who leaves takes no move along', () => {
  for (const asleep of [false, true])
    test(`when the room is ${asleep ? 'asleep' : 'awake'}`, async () => {
      const { world, alice, bob, phones } = await twoPhones();
      await playInTurn(world, phones, 7);
      if (asleep) expect(await world.sleep()).toBe(true);
      await world.leave(bob);
      expect(await saved(world)).toBe(7);
      expect(alice.room.roster.read().map(({ id }) => id)).toEqual(['alice']);
      await world.leave(alice);
      await world.sleep();
      const answer = await world.serve({ operation: 'read' });
      expect(answer.status).toBe(200);
      expect(world.failures).toEqual([]);
    });

  test('when everybody is cut off at once while the room is asleep', async () => {
    const { world, phones } = await twoPhones();
    await playInTurn(world, phones, 7);
    await world.sleep();
    await world.leave(...phones);
    expect(await saved(world)).toBe(7);
    await world.sleep();
    expect((await world.serve({ operation: 'read' })).status).toBe(200);
    expect(world.failures).toEqual([]);
  });

  test('and a room everybody left owes nobody a wait, even if nothing waited', async () => {
    const { world, alice, bob, phones } = await twoPhones();
    await playInTurn(world, phones, 1);
    await world.sleep();
    await world.leave(alice);
    await world.leave(bob);
    await world.sleep();
    const answer = await world.serve({ operation: 'read' });
    expect(answer.status).toBe(200);
    expect(world.kv.rowsWritten).toBe(2);
  });
});

describe('a room that no longer talks to an outdated app', () => {
  test('first saves the moves that app held', async () => {
    const { world, phones } = await twoPhones(turnsFor('1'));
    await playInTurn(world, phones, 7);
    await world.sleep();
    world.release(turnsFor('2'));
    expect((await world.serve({ operation: 'read' })).status).toBe(200);
    expect(phones.map(({ link }) => link.isConnected)).toEqual([false, false]);
    expect(await saved(world)).toBe(7);
    expect(world.failures).toEqual([]);
  });

  test('and after a crash takes them from the same app once it is up to date', async () => {
    const { world, alice, bob, phones } = await twoPhones(turnsFor('1'));
    await playInTurn(world, phones, 7);
    await Promise.all(phones.map(({ room }) => room.persistence.flush()));
    world.release(turnsFor('2'));
    await world.crash();
    await world.reconnect(bob);
    expect(await saved(world)).toBe(1);
    alice.room.close();
    const updated = await world.enter('alice', {
      storage: alice.storage,
      version: '2',
    });
    expect(confirmed(updated)).toBe(7);
    expect(await saved(world)).toBe(7);
  });
});

describe('a room that crashed', () => {
  test('gets the moves it had not saved back from the phones, and goes on', async () => {
    const { world, alice, bob, phones } = await twoPhones();
    await playInTurn(world, phones, 7);
    expect(await saved(world)).toBe(1);
    await world.crash();
    await world.reconnect(alice);
    await world.reconnect(bob);
    expect(phones.map(confirmed)).toEqual([7, 7]);
    expect(await saved(world)).toBe(7);
    await playInTurn(world, [bob, alice], 3);
    expect(phones.map(confirmed)).toEqual([10, 10]);
    expect(world.failures).toEqual([]);
  });

  test('takes them from an app that was started again', async () => {
    const { world, alice, phones } = await twoPhones();
    await playInTurn(world, phones, 7);
    await alice.room.persistence.flush();
    await world.crash();
    alice.room.close();
    const again = await world.enter('alice', { storage: alice.storage });
    expect(confirmed(again)).toBe(7);
    expect(await saved(world)).toBe(7);
  });

  test('waits ten seconds for the second player before it goes on', async () => {
    const { world, alice, phones } = await twoPhones();
    await playInTurn(world, phones, 6);
    await world.crash();
    await world.reconnect(alice);
    await play(world, alice);
    await world.pass(9_999);
    expect([movesIn(alice.room.state.read()), confirmed(alice)]).toEqual([
      7, 6,
    ]);
    await world.pass(1);
    expect(confirmed(alice)).toBe(7);
    expect(await saved(world)).toBe(7);
    expect(world.failures).toEqual([]);
  });
});

describe('a crash loses no move', () => {
  test('that only the second phone had heard of', async () => {
    const { world, alice, bob, phones } = await twoPhones();
    await playInTurn(world, phones, 4);
    bob.link.loseWhatComes();
    await play(world, alice);
    expect(phones.map(confirmed)).toEqual([5, 4]);
    await world.crash();
    await world.reconnect(bob);
    await world.reconnect(alice);
    expect(phones.map(confirmed)).toEqual([5, 5]);
    expect(await saved(world)).toBe(5);
  });

  test('that its player brings back, however late', async () => {
    for (const isStartedAgain of [false, true]) {
      const { world, alice, bob, phones } = await twoPhones();
      await playInTurn(world, phones, 3);
      alice.link.loseWhatComes();
      await play(world, bob);
      expect(phones.map(confirmed)).toEqual([3, 4]);
      await world.crash();
      await world.reconnect(alice);
      await world.pass(3_600_000);
      expect(await saved(world)).toBe(3);
      await bob.room.persistence.flush();
      const back = isStartedAgain
        ? await world.enter('bob', { storage: bob.storage })
        : bob;
      await world.reconnect(back);
      expect([alice, back].map(confirmed)).toEqual([4, 4]);
      expect(await saved(world)).toBe(4);
      expect(world.failures).toEqual([]);
    }
  });

  test('when the phones never noticed it: they are asked to come back', async () => {
    const { world, alice, bob, phones } = await twoPhones();
    await playInTurn(world, phones, 5);
    await world.sleep();
    world.forgetNotes();
    await play(world, bob);
    expect(phones.map(({ link }) => link.isConnected)).toEqual([false, false]);
    await world.reconnect(bob);
    await world.reconnect(alice);
    expect(phones.map(confirmed)).toEqual([6, 6]);
    expect(await saved(world)).toBe(6);
    expect(world.failures).toEqual([]);
  });
});

describe('somebody who asks a room that crashed', () => {
  test('is refused until a player is back, for ten minutes at most', async () => {
    const { world, phones } = await twoPhones();
    await playInTurn(world, phones, 6);
    await world.crash();
    const read = () => world.serve({ operation: 'read' });
    expect((await read()).status).toBe(503);
    await world.pass(599_999);
    expect((await read()).status).toBe(503);
    await world.pass(1);
    const answer = await read();
    expect(answer.status).toBe(200);
    expect(movesIn(Object(await answer.json()))).toBe(1);
    expect(world.failures).toEqual([]);
  });

  test('is answered as soon as the players are back', async () => {
    const { world, alice, phones } = await twoPhones();
    await playInTurn(world, phones, 6);
    await world.crash();
    await world.reconnect(alice);
    const answer = world.serve({ operation: 'read' });
    await world.settle();
    await world.pass(10_000);
    expect(movesIn(Object(await (await answer).json()))).toBe(6);
  });
});

describe('somebody who watches', () => {
  test('sees the moves that wait, and takes none along', async () => {
    const { world, phones } = await twoPhones();
    await playInTurn(world, phones, 4);
    const eve = await world.enter('eve');
    expect(confirmed(eve)).toBe(4);
    await playInTurn(world, phones, 2);
    expect(confirmed(eve)).toBe(6);
    await world.leave(eve);
    expect(await saved(world)).toBe(6);
  });

  test('does not end the wait for the players by coming back first', async () => {
    const { world, alice, bob, phones } = await twoPhones();
    const eve = await world.enter('eve');
    await playInTurn(world, phones, 2);
    eve.link.loseWhatComes();
    await playInTurn(world, phones, 2);
    await world.crash();
    await world.reconnect(eve);
    await world.pass(60_000);
    expect(await saved(world)).toBe(2);
    await world.reconnect(bob);
    await world.reconnect(alice);
    expect([alice, bob, eve].map(confirmed)).toEqual([4, 4, 4]);
    expect(await saved(world)).toBe(4);
  });

  test.each([4, 121])(
    'is only told what is saved by an app that keeps no moves after %i moves',
    async (moves) => {
      const { world, phones } = await twoPhones();
      await playInTurn(world, phones, moves);
      expect(await saved(world)).toBe(1);
      const eve = await world.enter('eve', { isOldApp: true });
      expect(confirmed(eve)).toBe(moves);
      expect(await saved(world)).toBe(moves);
    }
  );
});

describe('a phone that dials again while its old line is still open', () => {
  test('loses nothing, however late the room hears of it', async () => {
    const { world, alice, bob, phones } = await twoPhones();
    await playInTurn(world, phones, 5);
    const lines = phones.map(({ link }) => link.walkOutOfReach());
    await world.reconnect(alice);
    await world.reconnect(bob);
    await playInTurn(world, [bob, alice], 4);
    await world.sleep();
    await playInTurn(world, [bob, alice], 2);
    expect(phones.map(confirmed)).toEqual([11, 11]);
    await world.noticeThatTheyAreGone(lines);
    expect(await saved(world)).toBe(11);
    expect(world.failures).toEqual([]);
  });
});

describe('a phone that comes back with something else', () => {
  test.each([4, 120])(
    'cannot add a move the room never sealed after %i moves',
    async (moves) => {
      const { world, alice, bob, phones } = await twoPhones();
      await playInTurn(world, phones, moves);
      await world.crash();
      alice.link.changing = (frame) =>
        isPlainRecord(frame) && isPlainRecord(frame['returns'])
          ? { ...frame, returns: forged(frame['returns']) }
          : frame;
      await world.reconnect(alice);
      alice.link.changing = null;
      await world.reconnect(bob);
      expect(await saved(world)).toBe(moves);
      expect(phones.map(confirmed)).toEqual([moves, moves]);
    }
  );

  test('starts over when the room went on without it', async () => {
    const { world, alice, bob, phones } = await twoPhones();
    await playInTurn(world, phones, 4);
    bob.link.loseWhatComes();
    await play(world, alice);
    await world.crash();
    await world.reconnect(bob);
    await world.pass(10_000);
    await play(world, bob);
    await world.reconnect(alice);
    expect(phones.map(confirmed)).toEqual([5, 5]);
    expect(alice.room.history.read()).toEqual(bob.room.history.read());
    expect(await savedLog(world)).toEqual([...bob.room.history.read()]);
  });
});

function forged(returns: Record<string, unknown>): unknown {
  const { entries, ids } = returns;
  if (!Array.isArray(entries) || !Array.isArray(ids)) return returns;
  const last: unknown = entries.at(-1);
  const seq = isPlainRecord(last) ? Number(last['seq']) + 1 : 1;
  return {
    ...returns,
    ids: [...ids, 'forged'],
    entries: [...entries, { ...Object(last), seq }],
  };
}

test('somebody who is erased is gone from the moves that waited too', async () => {
  const { world, phones, bob } = await twoPhones();
  await playInTurn(world, phones, 5);
  const answer = await world.serve({
    operation: 'erase',
    identity: 'alice',
    replacement: 'deleted:1',
  });
  expect(answer.status).toBe(204);
  expect(JSON.stringify([...world.kv.values.values()])).not.toContain('alice');
  expect(confirmed(bob)).toBe(5);
  expect(String(turns.name)).toBe(TOPIC.split(':')[0] ?? '');
});

test('a keeper without a new limit still forces a flush after 80 held moves, even across sleep', async () => {
  const { world, phones, bob } = await twoPhones();
  await world.leave(bob);
  bob.link.changing = (frame) =>
    isPlainRecord(frame) ? { ...frame, entryLimit: undefined } : frame;
  await world.reconnect(bob);
  await playInTurn(world, phones, 81);
  expect(await saved(world)).toBe(1);
  expect(await world.sleep()).toBe(true);
  await play(world, bob);
  expect(await saved(world)).toBe(82);
  expect(phones.map(confirmed)).toEqual([82, 82]);
  expect(world.failures).toEqual([]);
});

test('both phones recover all 120 held moves after sleep and a crash', async () => {
  const { world, phones, alice, bob } = await twoPhones();
  await playInTurn(world, phones, 80);
  expect(await world.sleep()).toBe(true);
  await playInTurn(world, phones, 41);
  expect(await saved(world)).toBe(1);
  expect(world.kv.rowsWritten).toBe(1);
  await world.crash();
  await world.reconnect(alice);
  await world.reconnect(bob);
  expect(await saved(world)).toBe(121);
  expect(phones.map(confirmed)).toEqual([121, 121]);
  expect(world.failures).toEqual([]);
});

test('durable moves never wait for a second player to report them', async () => {
  const { world, phones } = await twoPhones({
    groupedSaves: {
      mayGroupIn: () => false,
      mayWait: () => true,
      keepers: () => ['alice', 'bob'],
    },
  });
  await playInTurn(world, phones, 70);
  expect(world.kv.rowsWritten).toBe(70);
  await world.crash();
  expect(await saved(world)).toBe(70);
  expect(world.failures).toEqual([]);
});
