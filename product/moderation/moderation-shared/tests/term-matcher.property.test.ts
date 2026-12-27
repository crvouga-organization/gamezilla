import { describe, expect, test } from 'bun:test';
import { assertProperty } from '@platform/property-shared/assert-property';
import {
  COLLAPSED_GROUP_HATE_RULES,
  type GroupHateRule,
  groupHateMatcher,
  SPACED_GROUP_HATE_RULES,
} from '@product/moderation-shared/group-hate';
import {
  GROUP_HATE_TERMS,
  SEVERE_TERM_LISTS,
  TARGETED_ABUSE_COLLAPSED_TERMS,
} from '@product/moderation-shared/hate-and-harm-terms';
import { anyTermMatcher } from '@product/moderation-shared/term-matcher';
import fc from 'fast-check';

const GROUPS = [
  ...GROUP_HATE_TERMS.protectedGroups,
  ...GROUP_HATE_TERMS.contextualGroups.split('|'),
];

const TERM_LISTS = [
  SEVERE_TERM_LISTS.extremismCollapsed,
  SEVERE_TERM_LISTS.slursCollapsed,
  SEVERE_TERM_LISTS.exploitationCollapsed,
  TARGETED_ABUSE_COLLAPSED_TERMS,
  GROUPS,
] as const;

const JOINERS = 'are be is i no alowed deathto america black white r s a'.split(
  ' '
);

const DEEPEST_NESTING = 3;

const arbSpelling = (term: string) =>
  fc.infiniteStream(fc.nat()).map((draws) => {
    const draw = (below: number) => Number(draws.next().value) % below;
    let text = term;
    for (let nesting = 0; nesting < DEEPEST_NESTING; nesting++) {
      text = text.replace(
        /\(\?:([^()]*)\)(\??)/g,
        (_group, choices: string, optional: string) => {
          if (optional === '?' && draw(2) === 0) return '';
          const options = choices.split('|');
          return options[draw(options.length)] ?? '';
        }
      );
    }
    return text.replace(/([a-z])\?/g, (_pair, letter: string) =>
      draw(2) === 0 ? '' : letter
    );
  });

const arbWord = fc
  .constantFrom(
    ...new Set([
      ...TERM_LISTS.flat(),
      ...GROUP_HATE_TERMS.derogatoryPredicates,
      ...GROUP_HATE_TERMS.sDerogatoryPredicates,
      ...GROUP_HATE_TERMS.derogatoryAdjectives,
      ...GROUP_HATE_TERMS.hostilePrefixes,
      ...GROUP_HATE_TERMS.hostileSuffixes,
      ...JOINERS,
    ])
  )
  .chain(arbSpelling);

const arbPiece = fc.oneof(
  { weight: 6, arbitrary: arbWord },
  {
    weight: 1,
    arbitrary: arbWord.map((word) => word.slice(0, -1)),
  },
  { weight: 1, arbitrary: fc.constantFrom(' ', ' r ', 'x') }
);

const arbText = fc
  .array(arbPiece, { minLength: 1, maxLength: 4 })
  .map((pieces) => pieces.join(''));

const everyPattern = (rules: readonly GroupHateRule[]) => {
  const patterns = rules.map((rule) => new RegExp(rule.source));
  return (text: string) => patterns.some((pattern) => pattern.test(text));
};

describe('the quick lookups give the verdict of the full patterns', () => {
  test('for every list of terms', () => {
    const lists = TERM_LISTS.map((terms) => ({
      quick: anyTermMatcher(terms),
      full: new RegExp(terms.join('|')),
    }));
    assertProperty(
      'term lookup = alternation',
      fc.property(arbText, (text) => {
        for (const { quick, full } of lists)
          expect(quick(text)).toBe(full.test(text));
      }),
      { numRuns: 2_000 }
    );
  });

  test('for every rule about groups of people', () => {
    for (const rules of [COLLAPSED_GROUP_HATE_RULES, SPACED_GROUP_HATE_RULES]) {
      const quick = groupHateMatcher(rules);
      const full = everyPattern(rules);
      assertProperty(
        'skipped group rules could not have matched',
        fc.property(arbText, (text) => {
          expect(quick(text)).toBe(full(text));
        }),
        { numRuns: 2_000 }
      );
    }
  });
});

describe('patterns built while checking a name', () => {
  function counted() {
    const built: string[] = [];
    const matches = groupHateMatcher(COLLAPSED_GROUP_HATE_RULES, (source) => {
      built.push(source);
      return new RegExp(source);
    });
    return { built, matches };
  }

  test('an ordinary name builds none', () => {
    const { built, matches } = counted();
    for (const name of ['sunyrok', 'quietpawn', 'fridaychesclub'])
      expect(matches(name)).toBe(false);
    expect(built).toEqual([]);
  });

  test('a rule is built once, and only when its words appear', () => {
    const { built, matches } = counted();
    expect(matches('blackknight')).toBe(false);
    expect(matches('blackbishop')).toBe(false);
    expect(built).toHaveLength(1);
  });
});
