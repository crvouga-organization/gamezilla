import { expect } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import {
  chooseBattleshipTarget,
  listenToBattleship,
  shootBattleship,
} from '@product/battleship-harness/battle-actions';
import { preferBattleshipReducedMotion } from '@product/battleship-harness/battleship-actions';
import {
  battleshipHeard,
  shotCells,
} from '@product/battleship-harness/battleship-view';
import { Given, Then, When } from '@product/test-world-harness/define';
import {
  type BattleshipWorld,
  cellNamed,
  remembered,
  sees,
  shipNamed,
} from './battleship-world';

const SETTLE_MS = 10_000;
const FOUND: Readonly<Partial<Record<string, string>>> = {
  hit: 'hit',
  miss: 'missed at',
};

function hears(w: BattleshipWorld, actor: string, words: RegExp) {
  return w.s.until((s) => battleshipHeard(s, actor), {
    maxMs: SETTLE_MS,
    pred: (heard) => words.test(heard),
  });
}

function escaped(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

Given('{actor} is listening to the app', async (w, actor: string) => {
  await w.s.apply(listenToBattleship, actor);
});
Given('{actor} prefers reduced motion', async (w, actor: string) => {
  await w.s.apply(preferBattleshipReducedMotion, actor);
});

When(
  '{actor} shoots at {word} with the keyboard',
  async (w, actor: string, cell: string) => {
    await w.s.apply(shootBattleship, actor, cellNamed(cell), true);
  }
);
When(
  '{actor} chooses {word} on her targeting board with the keyboard',
  async (w, actor: string, cell: string) => {
    await w.s.apply(chooseBattleshipTarget, actor, cellNamed(cell));
  }
);

Then(
  '{actor} cannot shoot at {word} again',
  async (w, actor: string, cell: string) => {
    const view = await sees(w, actor);
    const target = view.target[cellNamed(cell)];
    expect(target?.enabled).toBe(false);
    expect(target?.label).not.toStartWith('Fire at');
    expect(view.screen.current?.moves).toEqual(
      remembered(w, actor).screen.current?.moves
    );
  }
);
Then(
  '{actor} hears her shot at {word} is a {word}',
  async (w, actor: string, cell: string, result: string) => {
    const found = present(FOUND[result], 'FOUND[result]');
    const words = `\\bYou ${found} ${escaped(cell)}\\. \\S+ to fire\\.`;
    await hears(w, actor, new RegExp(words, 'i'));
  }
);
Then(
  "{actor} hears it is {actor}'s turn",
  async (w, actor: string, player: string) => {
    await hears(w, actor, new RegExp(`${escaped(player)} to fire\\.`, 'i'));
  }
);
Then(
  "{actor} hears {actor}'s shot at {word} on her own board",
  async (w, actor: string, shooter: string, cell: string) => {
    const words = `\\b${escaped(shooter)} (?:missed at|hit) ${escaped(cell)}\\. Your turn\\.`;
    await hears(w, actor, new RegExp(words, 'i'));
  }
);
Then(
  "{actor} hears she sank {actor}'s {word}",
  async (w, actor: string, owner: string, ship: string) => {
    const words = `\\bYou sank the ${shipNamed(ship)} at [A-J](?:10|[1-9])\\. ${escaped(owner)} to fire\\.`;
    await hears(w, actor, new RegExp(words, 'i'));
  }
);
Then(
  "{actor}'s targeting board shows her miss, her hits and the sunk {word} as different marks, not by colour alone",
  async (w, actor: string, ship: string) => {
    const target = (await sees(w, actor)).target;
    const shot = shotCells(target).map((cell) =>
      present(target[cell], 'target[cell]')
    );
    const misses = shot.filter((cell) => cell.mark === 'miss');
    const sunk = shot.filter((cell) => cell.mark === 'sunk');
    expect(misses).not.toEqual([]);
    expect(sunk).not.toEqual([]);
    for (const cell of sunk) {
      expect(cell.ship).toBe(shipNamed(ship));
      expect(cell.label).toMatch(/\bhit\b.*\bsunk\b/);
    }
    for (const cell of misses) expect(cell.label).toMatch(/\bmiss\b/);
    const glyphs = new Set([...misses, ...sunk].map((cell) => cell.glyph));
    expect(glyphs.has('')).toBe(false);
    expect(new Set(misses.map((cell) => cell.glyph)).size).toBe(1);
    expect(new Set(sunk.map((cell) => cell.glyph)).size).toBe(1);
    expect(glyphs.size).toBe(2);
  }
);
