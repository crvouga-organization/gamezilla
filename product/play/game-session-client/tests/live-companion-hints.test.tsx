import { afterEach, describe, expect, test } from 'bun:test';
import type { GameCompanion } from '@platform/turn-game-shared/game-companion';
import { cleanup } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import {
  accompanied,
  botGame,
  HINT,
  paintedScreen,
  QUIET,
  rewound,
} from './live-companion-fixture';

afterEach(cleanup);

describe('taking back a turn against a bot', () => {
  test('a revealed move stays hidden when another line reaches the same ply', async () => {
    const live = await accompanied(botGame(['a', 'b']));
    for (const _step of [1, 2, 3]) {
      live.companion().onHint();
      flush();
    }
    expect(live.pointed()).toBe('best');
    live.to(rewound(1));
    live.to(rewound(1, 'c', 'd'));
    expect(live.pointed()).toBeNull();
    expect(live.companion().canHint).toBe(true);
    expect(live.line().message).toBe(QUIET);
    live.companion().onHint();
    flush();
    expect(live.line().message).toBe('look for it');
  });

  test('a partial hint earns no credit for a move on another line', async () => {
    const live = await accompanied(botGame(['a', 'b']));
    live.companion().onHint();
    flush();
    live.to(rewound(1, 'c', 'd', 'best'));
    live.settle();
    expect(live.line().message).toBe(QUIET);
  });
});

describe('asking the companion in a game against a bot', () => {
  test('a hint leads up to the move a step at a time, and is gone with the position', async () => {
    const live = await accompanied(botGame(['a', 'b']));
    const steps: string[] = [];
    for (const _step of [1, 2, 3]) {
      expect(live.pointed()).toBeNull();
      expect(live.companion().canHint).toBe(true);
      live.companion().onHint();
      flush();
      steps.push(live.line().message);
    }
    expect(steps).toEqual(['look for it', 'look here', 'play this']);
    expect(live.pointed()).toBe('best');
    expect(live.companion().canHint).toBe(false);
    live.to(botGame(['a', 'b', 'c']));
    expect(live.pointed()).toBeNull();
  });

  // regression: first-hint-replaced-by-a-recorded-line
  test('every step is shown as written, spoken only when that text is recorded, and takes over from an older line', async () => {
    const live = await accompanied(botGame(['a', 'b']));
    for (const { message } of HINT.steps) {
      live.ask();
      expect(live.line()).toMatchObject({
        message,
        prompt: { message, exactOnly: true, answers: true },
      });
    }
  });

  test('every step marks its squares until the next step or the next move', async () => {
    const live = await accompanied(botGame(['a', 'b']));
    expect(live.marks()).toEqual([]);
    for (const { cells } of HINT.steps) {
      live.ask();
      expect(live.marks()).toEqual(cells);
    }
    live.to(botGame(['a', 'b', 'c']));
    expect(live.marks()).toEqual([]);
  });

  test('finding the move from a hint is noticed', async () => {
    const live = await accompanied(botGame(['a', 'b']));
    live.settle();
    live.companion().onHint();
    flush();
    live.play('a', 'b', 'best');
    expect(live.line().message).toContain("That's the one. Nicely spotted.");
  });

  test('a game between people has no companion', async () => {
    const live = await accompanied({
      ...botGame(['a']),
      mode: 'vs-human',
      black: { kind: 'person', person: 'bob' },
    });
    expect(live.shown()).toBeNull();
  });
});

describe('a hint without a move to offer', () => {
  test('a hint with no move to offer still answers, once, without a mark', async () => {
    const live = await accompanied(botGame(['a', 'b']), { hint: null });
    live.settle();
    live.ask();
    expect(live.line().message).toContain("can't find a clear best move");
    expect(live.companion().canHint).toBe(false);
    expect(live.pointed()).toBeNull();
    expect(live.marks()).toEqual([]);
    live.play('a', 'b', 'c', 'd');
    expect(live.companion().canHint).toBe(true);
  });

  test('a hint that fails to work out a move says so instead of staying silent', async () => {
    const live = await accompanied(
      botGame(['a', 'b']),
      {
        searchHint: () => ({
          think: () => {
            throw new Error('broken search');
          },
          found: () => null,
        }),
      },
      { hand: 'my tiles' }
    );
    live.ask();
    live.advance(20);
    expect(live.line().message).toContain("can't find a clear best move");
  });
});

describe('the first tap on the hint', () => {
  test('a pending hint cannot finish across another undo at the same position', async () => {
    const { live, paint } = await paintedScreen(rewound(1, 'a', 'b'));
    live.companion().onHint();
    flush();
    live.to(rewound(2, 'c', 'd'));
    paint();
    live.settle();
    expect(live.searched()).toEqual([]);
    expect(live.line().message).toBe(QUIET);
  });

  // regression: hint-searched-before-the-tap-showed
  test('a tap on the hint is shown before the move is searched for', async () => {
    const { live, paint } = await paintedScreen();
    live.settle();
    live.companion().onHint();
    flush();
    expect(live.line()).toMatchObject({ message: QUIET, mood: 'thinking' });
    live.companion().onHint();
    flush();
    expect(live.searched()).toEqual([]);
    paint();
    live.settle();
    expect(live.searched()).toEqual(['fixture:2']);
    expect(live.line().message).toBe('look for it');
  });

  test('gives up a search when the position moves on before it starts', async () => {
    const { live, paint } = await paintedScreen();
    live.companion().onHint();
    flush();
    live.to(botGame(['a', 'b', 'c']));
    paint();
    live.settle();
    expect(live.searched()).toEqual([]);
    expect(live.pointed()).toBeNull();
  });
});

describe('a hint that needs a search of a private hand', () => {
  function slowSearch() {
    const asked: unknown[] = [];
    let slices = 0;
    const searchHint: GameCompanion['searchHint'] = (request) => {
      asked.push(request);
      return {
        think: () => {
          slices += 1;
          return slices >= 3;
        },
        found: () => HINT,
      };
    };
    return { asked, searchHint, slices: () => slices };
  }

  test("works a slice at a time from the player's own hand, and answers when it is done", async () => {
    const { asked, searchHint, slices } = slowSearch();
    const live = await accompanied(
      botGame(['a', 'b']),
      { searchHint },
      { hand: 'my tiles' }
    );
    live.settle();
    live.ask();
    expect(live.line()).toMatchObject({ message: QUIET, mood: 'thinking' });
    live.advance(1);
    expect(slices()).toBeLessThan(3);
    live.settle();
    expect(slices()).toBe(3);
    expect(asked).toEqual([{ position: 'fixture:2', privateHand: 'my tiles' }]);
    expect(live.searched()).toEqual([]);
    expect(live.line().message).toBe('look for it');
  });

  test('stops searching when the position moves on', async () => {
    const { searchHint, slices } = slowSearch();
    const live = await accompanied(
      botGame(['a', 'b']),
      { searchHint },
      { hand: 'my tiles' }
    );
    live.ask();
    live.advance(1);
    live.to(botGame(['a', 'b', 'c']));
    const before = slices();
    live.settle();
    expect(slices()).toBe(before);
    expect(live.marks()).toEqual([]);
  });

  test('is offered only once the hand has arrived', async () => {
    const { searchHint } = slowSearch();
    const live = await accompanied(botGame(['a', 'b']), { searchHint });
    expect(live.companion().canHint).toBe(false);
    live.hold('my tiles');
    expect(live.companion().canHint).toBe(true);
  });
});
