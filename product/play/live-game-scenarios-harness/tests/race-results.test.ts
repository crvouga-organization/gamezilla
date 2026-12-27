import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { roomVirtual } from '@platform/room-harness/boot';
import {
  decode,
  networkRace,
} from '@product/game-session-harness/network-race';
import { GameSessionsAttr } from '@product/game-session-shared/game-session-state';
import { createRaceRecord } from '../src/race-record';
import { openRaceWorld, raceIn } from '../src/race-world';

test('the room awards white the race only after reaching distance 10,000', async () => {
  const race = present(
    networkRace.registration.simulation,
    'the counting race'
  );
  const at = (distance: number) => ({ distance, luck: 0, inputs: [] });
  expect(race.result(at(9_999))).toBeNull();
  expect(race.result(at(10_000))).toEqual({
    winner: 'white',
    reason: 'finish line',
  });

  const session = await roomVirtual().open(26);
  try {
    const world = await openRaceWorld(session);
    await world.kit.runFor(9_450);
    expect(raceIn(world).status).toBe('active');
    await world.kit.runFor(250);
    const game = raceIn(world);
    expect(game.status).toBe('completed');
    expect(game.outcome).toBe('white wins by finish line');
    expect(decode(game.fen)?.distance).toBeGreaterThanOrEqual(10_000);

    const record = createRaceRecord();
    const current = { ...game, fen: race.codec.encode(at(9_999)) };
    record.committed(
      GameSessionsAttr({ current, history: [] }),
      session.ports.clock.now()
    );
    expect(record.brokenBy('result-is-earned')).toContain(
      'before the finish line'
    );
  } finally {
    await session.dispose();
  }
});

test.each([
  { away: ['alice'], outcome: 'black wins because the opponent stayed away' },
  { away: ['bob'], outcome: 'white wins because the opponent stayed away' },
  { away: ['alice', 'bob'], outcome: 'cancelled' },
])(
  'the room waits 30 seconds after the last departure of $away',
  async ({ away, outcome }) => {
    const session = await roomVirtual().open(26);
    try {
      const world = await openRaceWorld(session);
      for (const [index, player] of away.entries()) {
        if (index > 0) await world.kit.runFor(4_000);
        await world.kit.node(player).disconnect();
      }
      const leftAt = session.ports.clock.now();
      await world.kit.runFor(29_999);
      const paused = raceIn(world);
      expect(paused.status).toBe('active');
      expect(paused.execution?.phase).toBe('paused');
      expect(decode(paused.fen)?.distance).toBeLessThan(10_000);
      await world.kit.runFor(1);
      const game = raceIn(world);
      expect(game.endedAt).toBe(leftAt + 30_000);
      expect(game.fen).toBe(paused.fen);
      expect(game.status).toBe(
        outcome === 'cancelled' ? 'cancelled' : 'completed'
      );
      expect(game.outcome).toBe(outcome);
      expect(world.record.brokenBy('result-is-earned')).toBeNull();

      const record = createRaceRecord();
      record.present(
        ['alice', 'bob'].filter((person) => !away.includes(person)),
        leftAt
      );
      const absentSide = away.includes('alice') ? 'white' : 'black';
      const current = {
        ...game,
        status: 'completed' as const,
        outcome: `${absentSide} wins because the opponent stayed away`,
      };
      record.committed(
        GameSessionsAttr({ current, history: [] }),
        leftAt + 30_000
      );
      expect(record.brokenBy('result-is-earned')).not.toBeNull();
    } finally {
      await session.dispose();
    }
  }
);
