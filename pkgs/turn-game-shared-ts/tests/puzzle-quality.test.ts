import { expect, test } from 'bun:test';
import {
  assertBundledPuzzleQuality,
  evaluateBundledPuzzleQuality,
  isPuzzleDifficulty,
  PUZZLE_DIFFICULTIES,
  puzzleDifficultyRank,
  UNIVERSAL_PUZZLE_QUALITY_RULES,
} from '@pkgs/turn-game-shared-ts/bundled-puzzle-quality';
import {
  assertPuzzleContentRegistration,
  type BundledPuzzlePack,
  type PuzzleContent,
} from '@pkgs/turn-game-shared-ts/puzzle-content';
import { warehousePuzzleContent } from './warehouse-puzzle';

const VALID_PACKS: readonly BundledPuzzlePack[] = [
  {
    id: 'pack-a',
    title: 'Pack A',
    description: 'Introductory corridor',
    puzzles: [
      {
        id: 'p1',
        title: 'Push right',
        description: 'Push the box onto the goal.',
        difficulty: 'Beginner',
        definition: 'corridor',
        witness: ['right', 'right'],
      },
    ],
  },
];

const BROKEN_PACKS: readonly BundledPuzzlePack[] = [
  {
    id: 'pack-1',
    title: 'First',
    description: 'Valid description',
    puzzles: [
      {
        id: 'dup-id',
        title: 'Same title',
        description: 'Desc 1',
        difficulty: 'Hard',
        definition: 'corridor',
        witness: ['right', 'right'],
      },
      {
        id: 'dup-id',
        title: 'Same title',
        description: '',
        difficulty: 'Easy',
        definition: 'corridor',
        witness: ['left'],
      },
    ],
  },
  {
    id: 'pack-2',
    title: '',
    description: 'Second',
    puzzles: [
      {
        id: 'bad-diff',
        title: 'Unknown tier',
        description: 'Has custom difficulty',
        difficulty: 'Impossible',
        definition: 'corridor',
        witness: ['right', 'right'],
      },
    ],
  },
];

const REGRESSED_PACK_ORDER: readonly BundledPuzzlePack[] = [
  {
    id: 'hard-first',
    title: 'Hard',
    description: 'Starts hard',
    puzzles: [
      {
        id: 'h1',
        title: 'Step 1',
        description: 'Valid',
        difficulty: 'Hard',
        definition: 'corridor',
        witness: ['right', 'right'],
      },
    ],
  },
  {
    id: 'easy-later',
    title: 'Easy',
    description: 'Drops back to easy',
    puzzles: [
      {
        id: 'e1',
        title: 'Step 2',
        description: 'Valid',
        difficulty: 'Easy',
        definition: 'corridor',
        witness: ['right', 'right'],
      },
    ],
  },
];

test('universal rules and difficulty ordering form a closed, consistent contract', () => {
  expect(PUZZLE_DIFFICULTIES).toEqual([
    'Beginner',
    'Easy',
    'Medium',
    'Hard',
    'Expert',
    'Master',
  ]);
  expect(
    PUZZLE_DIFFICULTIES.map((label) => puzzleDifficultyRank(label))
  ).toEqual([0, 1, 2, 3, 4, 5]);
  expect(puzzleDifficultyRank('Unknown')).toBe(-1);
  expect(isPuzzleDifficulty('Hard')).toBe(true);
  expect(isPuzzleDifficulty('Unknown')).toBe(false);

  const ids = UNIVERSAL_PUZZLE_QUALITY_RULES.map((rule) => rule.id);
  expect(new Set(ids).size).toBe(ids.length);
  for (const rule of UNIVERSAL_PUZZLE_QUALITY_RULES) {
    expect(rule.title.length).toBeGreaterThan(0);
    expect(rule.requirement.length).toBeGreaterThan(0);
    expect(rule.remedy.length).toBeGreaterThan(0);
  }
});

test('evaluateBundledPuzzleQuality catches every universal quality violation', () => {
  expect(
    evaluateBundledPuzzleQuality(
      'warehouse',
      warehousePuzzleContent,
      VALID_PACKS
    )
  ).toEqual([]);
  expect(() =>
    assertBundledPuzzleQuality('warehouse', warehousePuzzleContent, VALID_PACKS)
  ).not.toThrow();

  const rules = new Set(
    evaluateBundledPuzzleQuality(
      'warehouse',
      warehousePuzzleContent,
      BROKEN_PACKS
    ).map((item) => item.rule)
  );
  for (const expectedRule of [
    'PQ-ID-UNIQUE',
    'PQ-COPY-PRESENT',
    'PQ-DIFFICULTY-KNOWN',
    'PQ-WITHIN-PACK-PROGRESSION',
    'PQ-DEFINITION-UNIQUE',
    'PQ-WITNESS-VALID',
  ]) {
    expect(rules.has(expectedRule)).toBe(true);
  }

  expect(
    evaluateBundledPuzzleQuality(
      'warehouse',
      warehousePuzzleContent,
      REGRESSED_PACK_ORDER
    ).some((item) => item.rule === 'PQ-PACK-PROGRESSION')
  ).toBe(true);
});

test('evaluateBundledPuzzleQuality appends and asserts game-specific contract findings', () => {
  const customContent: PuzzleContent = {
    ...warehousePuzzleContent,
    quality: {
      rules: [
        {
          id: 'WH-CUSTOM',
          pillar: 'minimality',
          scope: 'game',
          title: 'Custom rule',
          requirement: 'Enforce custom domain check.',
          remedy: 'Fix the custom violation.',
        },
      ],
      assessCatalog: () => [
        {
          rule: 'WH-CUSTOM',
          target: 'pack-a/p1',
          message: 'Custom finding',
          remedy: 'Fix it.',
        },
      ],
    },
  };
  expect(() =>
    assertPuzzleContentRegistration('warehouse', customContent)
  ).not.toThrow();
  expect(() =>
    assertBundledPuzzleQuality('warehouse', customContent, VALID_PACKS)
  ).toThrow('WH-CUSTOM');
});
