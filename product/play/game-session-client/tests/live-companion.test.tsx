import { afterEach, describe, expect, test } from 'bun:test';
import { cleanup } from '@solidjs/testing-library';
import {
  accompanied,
  botGame,
  QUIET,
  remark,
  rewound,
  slip,
} from './live-companion-fixture';

afterEach(cleanup);

describe('commentary after taking back a turn', () => {
  test('clears speech immediately and reviews the replacement at the same ply', async () => {
    const live = await accompanied(botGame(['a', 'b']), {
      remarks: { A: [slip('old', { cells: ['a1'] })], C: [slip('new')] },
    });
    live.settle();
    expect(live.line().message).toBe('old');
    live.to(rewound(1, 'c', 'd'));
    expect(live.line()).toMatchObject({ message: QUIET, hushed: true });
    expect(live.line().prompt?.focus).toBeUndefined();
    live.settle();
    expect(live.line()).toMatchObject({ message: 'new', move: { label: 'C' } });
    const learned = await live.memory();
    expect(learned).toMatchObject({
      game: 'g1',
      habits: { old: 1, new: 1 },
    });
    live.to(rewound(2, 'a', 'b'));
    live.settle();
    expect(live.line().message).toBe(QUIET);
    expect(await live.memory()).toEqual(learned);
  });

  test('keeps learned habits without greeting again or recounting retained moves', async () => {
    const live = await accompanied(botGame([]), {
      remarks: { A: [slip('first')], C: [slip('second')] },
    });
    live.play('a', 'b');
    live.play('a', 'b', 'c', 'd');
    const learned = await live.memory();
    expect(learned).toMatchObject({ habits: { first: 1, second: 1 } });
    live.to(rewound(1, 'a', 'b'));
    live.settle();
    expect(live.line().message).toBe(QUIET);
    live.to(rewound(1, 'a', 'b', 'e'));
    live.settle();
    expect(live.line().message).toBe(QUIET);
    live.to(rewound(2, 'a', 'b'));
    live.to(rewound(3));
    live.settle();
    expect(await live.memory()).toEqual(learned);
  });
});

describe('the companion in a game against a bot', () => {
  test('greets, then settles into what to aim for, shown without being announced', async () => {
    const live = await accompanied(botGame([]));
    expect(live.line()).toMatchObject({ message: 'hello', mood: 'pleased' });
    live.to(botGame(['a']));
    expect(live.line().message).toBe('hello');
    live.settle();
    expect(live.line()).toMatchObject({
      message: QUIET,
      hushed: true,
      prompt: { query: { concept: 'observing' } },
    });
    expect(live.line().move).toBeUndefined();
  });

  test('speaks up for a move that matters, until the next move is made', async () => {
    const live = await accompanied(botGame([]), {
      remarks: { C: [slip('that loses the knight', { tone: 'guide' })] },
      grades: { C: 'mistake' },
    });
    live.play('a', 'b', 'c');
    expect(live.line()).toMatchObject({
      message: 'that loses the knight',
      mood: 'concerned',
      move: { label: 'C', grade: 'mistake' },
    });
    live.play('a', 'b', 'c', 'd');
    expect(live.line().message).toBe('that loses the knight');
    live.play('a', 'b', 'c', 'd', 'e', 'f', 'g');
    expect(live.line().message).toBe(QUIET);
  });

  test('has something kind to say about the answer to a slip, once a game', async () => {
    const live = await accompanied(botGame([]), {
      remarks: { A: [slip('one')], E: [slip('two')] },
      grades: { A: 'mistake', E: 'mistake' },
    });
    live.play('a');
    live.play('a', 'b', 'c');
    expect(live.line()).toMatchObject({ mood: 'pleased' });
    expect(live.line().message).toContain(
      'Nice recovery. Back on steady ground.'
    );
    live.play('a', 'b', 'c', 'd', 'e');
    expect(live.line().message).toBe('two');
    live.play('a', 'b', 'c', 'd', 'e', 'f', 'g');
    expect(live.line().message).toBe(QUIET);
  });

  test('a danger on the board is said before anything else', async () => {
    const live = await accompanied(botGame(['a']), {
      dangers: [remark('mind your queen', { mood: 'alarmed' })],
      remarks: { B: [remark('they slipped', { minimumTurns: 1 })] },
    });
    live.play('a', 'b');
    expect(live.line()).toMatchObject({
      message: 'mind your queen',
      mood: 'alarmed',
    });
  });
});

describe('a game against a bot whose game has no companion of its own', () => {
  test('leaves public guidance to the board and never offers private hints', async () => {
    const live = await accompanied(botGame([]), {}, { load: 'none' });
    expect(live.shown()).toBeNull();
    live.to({ ...botGame(['a']), turn: 'black' });
    expect(live.shown()).toBeNull();
    expect(live.asked()).toHaveLength(0);
  });

  test('is absent between people', async () => {
    const live = await accompanied(
      {
        ...botGame([]),
        mode: 'vs-human',
        black: { kind: 'person', person: 'bob' },
      },
      {},
      { load: 'none' }
    );
    expect(live.shown()).toBeNull();
  });
});

describe('a companion that is not ready yet', () => {
  // regression: game-actions-shift-when-companion-arrives
  test('holds the hint in its place, unable to be asked, while it loads', async () => {
    const live = await accompanied(botGame([]), {}, { load: 'still loading' });
    expect(live.shown()).toMatchObject({ line: null, canHint: false });
    live.to(botGame(['a']));
    live.settle();
    expect(live.shown()).toMatchObject({ line: null, canHint: false });
  });

  test('gives the place up when it cannot be loaded', async () => {
    const live = await accompanied(botGame([]), {}, { load: 'failed to load' });
    expect(live.shown()).toBeNull();
  });

  // regression: one-lost-download-ended-the-hints
  test('comes back with the next game once it can be loaded', async () => {
    const live = await accompanied(
      botGame([]),
      {},
      { load: 'failed at first' }
    );
    expect(live.shown()).toBeNull();
    live.advance(1_000);
    for (let turn = 0; turn < 8; turn += 1) await Promise.resolve();
    live.advance(1);
    expect(live.shown()).toBeNull();
    live.to({ ...botGame([]), id: 'the-next-game' });
    expect(live.shown()).not.toBeNull();
    live.settle();
    expect(live.shown()?.canHint).toBe(true);
  });
});
