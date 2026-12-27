import { GROUP_HATE_TERMS } from './hate-and-harm-terms';
import { anyTermMatcher, patternMatcher } from './term-matcher';

const PROTECTED_GROUP = GROUP_HATE_TERMS.protectedGroups.join('|');
const CONTEXTUAL_GROUPS = GROUP_HATE_TERMS.contextualGroups;
const DEROGATORY_PREDICATE = GROUP_HATE_TERMS.derogatoryPredicates.join('|');
const S_DEROGATORY_PREDICATE = GROUP_HATE_TERMS.sDerogatoryPredicates.join('|');
const HOSTILE_GROUP_SUFFIX = GROUP_HATE_TERMS.hostileSuffixes.join('|');
const HOSTILE_GROUP_PREFIX = GROUP_HATE_TERMS.hostilePrefixes.join('|');
const DEROGATORY_GROUP_ADJECTIVE =
  GROUP_HATE_TERMS.derogatoryAdjectives.join('|');
const GROUP_MODIFIER =
  '(?:al|the|every|those|these|dirty|filthy|evil|stupid|dumb|ugly|gredy|fucking)?';
const GROUP_COPULA = '(?:are|is|be|were|alare|shouldbe|mustbe)';
const GROUP_COPULA_BEFORE_E = '(?:ar|be|wer|alar|shouldb|mustb)';

const namesProtectedGroup = anyTermMatcher(GROUP_HATE_TERMS.protectedGroups);
const namesContextualGroup = anyTermMatcher(CONTEXTUAL_GROUPS.split('|'));

export type GroupHateRule = {
  readonly possible: (text: string) => boolean;
  readonly source: string;
};

export const COLLAPSED_GROUP_HATE_RULES: readonly GroupHateRule[] = [
  {
    possible: namesProtectedGroup,
    source: `(?:${PROTECTED_GROUP})${GROUP_COPULA}(?:${DEROGATORY_PREDICATE})`,
  },
  {
    possible: namesProtectedGroup,
    source: `(?:${PROTECTED_GROUP})${GROUP_COPULA_BEFORE_E}evil`,
  },
  {
    possible: namesProtectedGroup,
    source: `(?:${PROTECTED_GROUP})i(?:${S_DEROGATORY_PREDICATE})`,
  },
  {
    possible: namesProtectedGroup,
    source: `(?:${PROTECTED_GROUP})(?:${HOSTILE_GROUP_SUFFIX})`,
  },
  {
    possible: anyTermMatcher(['black', 'white']),
    source:
      '(?:blacks?|whites?)(?:sucks?|stinks?|shoulddie|mustdie|nedtodie|deservetodie)',
  },
  {
    possible: namesProtectedGroup,
    source: `(?:${HOSTILE_GROUP_PREFIX})${GROUP_MODIFIER}(?:${PROTECTED_GROUP})`,
  },
  {
    possible: namesProtectedGroup,
    source: `(?:${DEROGATORY_GROUP_ADJECTIVE})(?:${PROTECTED_GROUP})`,
  },
  {
    possible: namesContextualGroup,
    source: `(?:${CONTEXTUAL_GROUPS})(?:are|shouldbe|mustbe)(?:${DEROGATORY_PREDICATE})`,
  },
  {
    possible: namesContextualGroup,
    source: `(?:${CONTEXTUAL_GROUPS})(?:ar|shouldb|mustb)evil`,
  },
  {
    possible: namesContextualGroup,
    source: `(?:ihate|kilal|murderal|deathto|burnal|gasal|fuckal|anti)(?:${CONTEXTUAL_GROUPS})(?:$|[^a-z])`,
  },
  {
    possible: anyTermMatcher(['alowed']),
    source: `no(?:${PROTECTED_GROUP}|${CONTEXTUAL_GROUPS})alowed`,
  },
  {
    possible: anyTermMatcher(['deathto']),
    source: 'deathto(?:america|israel|palestine|europe|thewest|west)',
  },
];

export const SPACED_GROUP_HATE_RULES: readonly GroupHateRule[] = [
  {
    possible: (text) => /\sr\s/.test(text),
    source: `\\b(?:${PROTECTED_GROUP}|${CONTEXTUAL_GROUPS})\\s+r\\s+(?:${DEROGATORY_PREDICATE})\\b`,
  },
];

export function groupHateMatcher(
  rules: readonly GroupHateRule[],
  compile?: (source: string) => RegExp
): (text: string) => boolean {
  const compiled = rules.map((rule) => ({
    possible: rule.possible,
    matches: patternMatcher(rule.source, compile),
  }));
  return (text) =>
    compiled.some((rule) => rule.possible(text) && rule.matches(text));
}
