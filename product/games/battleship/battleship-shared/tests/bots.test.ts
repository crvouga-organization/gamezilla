import { describe, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { assertProperty } from '@platform/property-shared/assert-property';
import type { BotDifficulty } from '@platform/turn-game-shared/game-rules';
import { createSeededRng } from '@platform/uuid-shared/seeded-rng';
import {
  BATTLESHIP_BOT_DELAY_MS,
  battleshipBotScanCandidates,
  battleshipBots,
  battleshipBotThinkTimeMs,
  chooseBattleshipShot,
} from '@product/battleship-shared/battleship-bot';
import fc from 'fast-check';
import {
  type Chooser,
  playOut,
  rules,
  seededFleets,
} from './battleship-oracle';

const DIFFICULTIES: readonly BotDifficulty[] = ['easy', 'medium', 'hard'];
const at = (actions: readonly string[]) =>
  rules.replay(actions, actions.length);
function botChooser(
  seed: string,
  white: BotDifficulty,
  black: BotDifficulty
): Chooser {
  const random = createSeededRng(`battleship-bot-${seed}`).random;
  return (position, mover) =>
    battleshipBots.choose(
      position,
      mover === 'white' ? white : black,
      random,
      null
    );
}
const ADJACENT_TO_E5 = ['d5', 'f5', 'e4', 'e6'];
const DRAWS = [0, 0.25, 0.5, 0.75, 0.999_999];

const botsFinish = fc.property(
  fc.integer({ min: 0, max: 1_000_000 }),
  fc.constantFrom(...DIFFICULTIES),
  fc.constantFrom(...DIFFICULTIES),
  (seed, white, black) => {
    const fleets = seededFleets(`bots-${seed}`);
    const game = playOut(fleets, botChooser(String(seed), white, black));
    const illegal = game.steps.filter(
      (step) => !rules.legal(step.before).includes(step.proposal)
    );
    expect(illegal).toEqual([]);
    expect(game.steps.length).toBeLessThanOrEqual(199);
    expect(game.steps.at(-1)?.played.winner).not.toBeNull();
    for (const difficulty of DIFFICULTIES)
      expect(
        battleshipBots.choose(game.position, difficulty, () => 0, null)
      ).toBe(null);
  }
);

describe('battleship bots', () => {
  test('offers three strengths and pauses long enough for board focus transitions', () => {
    expect(battleshipBots.difficulties).toEqual(['easy', 'medium', 'hard']);
    expect(battleshipBots.delayMs).toBe(BATTLESHIP_BOT_DELAY_MS);
    expect(BATTLESHIP_BOT_DELAY_MS).toBeGreaterThanOrEqual(1500);
  });
  test('two bots play only legal, fresh cells and finish within 199 shots', () =>
    assertProperty('bots finish', botsFinish));
  // regression: battleship-nightly-repeated-parsing
  test('the pinned nightly bot corpus finishes within the ordinary deadline', () =>
    assertProperty('pinned nightly bots', botsFinish, {
      seed: 424_242,
      numRuns: 200,
    }));
  test('easy draws uniformly among the legal cells by its random value', () => {
    const start = rules.initial();
    expect(chooseBattleshipShot(start, 'easy', () => 0)).toBe('a1');
    expect(chooseBattleshipShot(start, 'easy', () => 0.5)).toBe('a6');
    expect(chooseBattleshipShot(start, 'easy', () => 0.999_999)).toBe('j10');
  });
  test('medium hunts on one colour of the checkerboard', () => {
    for (const draw of DRAWS) {
      const cell = present(
        chooseBattleshipShot(rules.initial(), 'medium', () => draw),
        "chooseBattleshipShot(rules.initial(), 'medium', () => draw)"
      );
      const column = 'abcdefghij'.indexOf(present(cell[0], 'cell[0]'));
      expect((column + Number(cell.slice(1)) - 1) % 2).toBe(0);
    }
  });
});

describe('battleship bots', () => {
  test('medium and hard follow up an unresolved hit next to it', () => {
    const position = at(['e5:hit', 'a1:miss']);
    for (const difficulty of ['medium', 'hard'] as const)
      for (const draw of DRAWS)
        expect(ADJACENT_TO_E5).toContain(
          present(
            chooseBattleshipShot(position, difficulty, () => draw),
            'chooseBattleshipShot(position, difficulty, () => draw)'
          )
        );
  });
  test('medium and hard extend a line of aligned hits', () => {
    const position = at(['e5:hit', 'a1:miss', 'f5:hit', 'a2:miss']);
    for (const difficulty of ['medium', 'hard'] as const)
      for (const draw of DRAWS)
        expect(['d5', 'g5']).toContain(
          present(
            chooseBattleshipShot(position, difficulty, () => draw),
            'chooseBattleshipShot(position, difficulty, () => draw)'
          )
        );
    const capped = at([
      ...['e5:hit', 'a1:miss', 'f5:hit', 'a2:miss', 'd5:miss', 'a3:miss'],
    ]);
    for (const draw of DRAWS)
      expect(chooseBattleshipShot(capped, 'medium', () => draw)).toBe('g5');
  });
  test('a sunk ship no longer draws fire to its neighbours', () => {
    const sunk = at(['e5:hit', 'a1:miss', 'f5:sunk:destroyer', 'a2:miss']);
    const missed = at(['e5:miss', 'a1:miss', 'f5:miss', 'a2:miss']);
    for (const difficulty of ['medium', 'hard'] as const)
      for (const draw of DRAWS)
        expect(chooseBattleshipShot(sunk, difficulty, () => draw)).toBe(
          chooseBattleshipShot(missed, difficulty, () => draw)
        );
  });
});

describe('battleship bots', () => {
  test('the bot never sees a fleet: hidden fleets change its shots only through public outcomes', () => {
    expect(chooseBattleshipShot.length).toBe(3);
    expect(battleshipBots.choose.length).toBe(3);
    for (let seed = 0; seed < 12; seed++)
      for (const difficulty of DIFFICULTIES) {
        const play = (hidden: string) =>
          playOut(
            seededFleets(`${hidden}-${seed}`),
            botChooser(`noninterference-${seed}`, difficulty, difficulty)
          );
        const left = play('left');
        const right = play('right');
        const diverged = left.actions.findIndex(
          (action, ply) => right.actions[ply] !== action
        );
        const shared = diverged === -1 ? left.steps.length : diverged + 1;
        expect(
          right.steps.slice(0, shared).map((step) => step.proposal)
        ).toEqual(left.steps.slice(0, shared).map((step) => step.proposal));
      }
  });
  test('over the same 30 games, hard finishes sooner than medium, and medium than easy', () => {
    const average = (difficulty: BotDifficulty) => {
      let shots = 0;
      for (let seed = 0; seed < 30; seed++) {
        const fleets = seededFleets(`strength-${seed}`);
        const chooser = botChooser(`strength-${seed}`, difficulty, difficulty);
        shots += playOut(fleets, chooser).steps.length;
      }
      return shots / 30;
    };
    const easy = average('easy');
    const medium = average('medium');
    const hard = average('hard');
    expect(hard).toBeLessThan(medium);
    expect(medium).toBeLessThan(easy);
  });
  test('easy bot follows up near an unresolved hit on lower draws like a casual player', () => {
    const position = at(['e5:hit', 'a1:miss']);
    const shot = present(
      chooseBattleshipShot(position, 'easy', () => 0.1),
      'chooseBattleshipShot easy follow-up'
    );
    expect(ADJACENT_TO_E5).toContain(shot);
  });
  test('bot think times vary naturally across seeds and respond faster on clear follow-ups', () => {
    const open = rules.initial();
    const aligned = at(['e5:hit', 'a1:miss', 'f5:hit', 'a2:miss']);
    const openSamples = Array.from({ length: 20 }, (_, seed) =>
      battleshipBotThinkTimeMs(open, 'medium', seed + 1)
    );
    const alignedSamples = Array.from({ length: 20 }, (_, seed) =>
      battleshipBotThinkTimeMs(aligned, 'medium', seed + 1)
    );
    expect(new Set(openSamples).size).toBeGreaterThan(5);
    for (const ms of [...openSamples, ...alignedSamples]) {
      expect(ms).toBeGreaterThanOrEqual(1250);
      expect(ms).toBeLessThanOrEqual(3200);
    }
    const avg = (xs: readonly number[]) =>
      xs.reduce((sum, x) => sum + x, 0) / xs.length;
    expect(avg(alignedSamples)).toBeLessThan(avg(openSamples));
  });
  test('scan candidates are distinct legal cells and focus around unresolved hits', () => {
    const hitPos = at(['e5:hit', 'a1:miss']);
    const candidates = battleshipBotScanCandidates(
      hitPos,
      'medium',
      createSeededRng('scan-hit').random,
      4
    );
    expect(candidates.length).toBe(4);
    expect(new Set(candidates).size).toBe(4);
    for (const cell of candidates) {
      expect(ADJACENT_TO_E5).toContain(cell);
    }
  });
});
