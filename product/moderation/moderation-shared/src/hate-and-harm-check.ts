import { predicateCheck } from '@platform/text-safety-shared/check';

import {
  COLLAPSED_GROUP_HATE_RULES,
  groupHateMatcher,
  SPACED_GROUP_HATE_RULES,
} from './group-hate';
import {
  SAFE_WORDS,
  SEVERE_TERM_LISTS,
  TARGETED_ABUSE_COLLAPSED_TERMS,
} from './hate-and-harm-terms';
import { anyTermMatcher } from './term-matcher';

const HOMOGLYPHS: Readonly<Record<string, string>> = {
  а: 'a',
  е: 'e',
  ё: 'e',
  о: 'o',
  р: 'p',
  с: 'c',
  у: 'y',
  х: 'x',
  і: 'i',
  ї: 'i',
  ј: 'j',
  ѕ: 's',
  к: 'k',
  м: 'm',
  н: 'h',
  т: 't',
  ѵ: 'v',
  ԝ: 'w',
  α: 'a',
  ε: 'e',
  ι: 'i',
  κ: 'k',
  ν: 'v',
  ο: 'o',
  ρ: 'p',
  τ: 't',
  χ: 'x',
  ß: 'ss',
  ł: 'l',
  ø: 'o',
  đ: 'd',
};

const LEET_LETTERS: Readonly<Record<string, string>> = {
  '0': 'o',
  '1': 'i',
  '3': 'e',
  '4': 'a',
  '5': 's',
  '7': 't',
  '8': 'b',
  '@': 'a',
  $: 's',
  '!': 'i',
  '|': 'i',
};

const HOMOGLYPH_PATTERN = new RegExp(
  `[${Object.keys(HOMOGLYPHS).join('')}]`,
  'g'
);
const LEET_PATTERN = /[0134578@$!|]/g;

type NormalizedText = {
  readonly base: string;
  readonly compact: string;
  readonly collapsed: string;
  readonly compactAlnum: string;
  readonly tokens: readonly string[];
  readonly collapsedTokens: readonly string[];
  readonly spacedCollapsed: string;
};

function foldBase(raw: string): string {
  return raw
    .normalize('NFKC')
    .normalize('NFKD')
    .replace(/\p{Mn}/gu, '')
    .toLowerCase()
    .replace(HOMOGLYPH_PATTERN, (char) => HOMOGLYPHS[char] ?? char);
}

function collapseRuns(value: string): string {
  return value.replace(/([a-z])\1+/g, '$1');
}

function decodeLeet(value: string): string {
  return value.replace(LEET_PATTERN, (char) => LEET_LETTERS[char] ?? char);
}

export function normalizeModerationText(raw: string): NormalizedText {
  const splitCamel = raw.replace(/(?<=[a-z])(?=[A-Z])/g, ' ');
  const base = foldBase(raw);
  const spacedBase = foldBase(splitCamel);
  const compactAlnum = base.replace(/[^a-z0-9]/g, '');
  const compact = decodeLeet(base).replace(/[^a-z]/g, '');
  const collapsed = collapseRuns(compact);
  const tokens = decodeLeet(spacedBase)
    .replace(/[^a-z]+/g, ' ')
    .trim()
    .split(' ')
    .filter((token) => token.length > 0);
  const collapsedTokens = tokens.map(collapseRuns);
  return {
    base,
    compact,
    collapsed,
    compactAlnum,
    tokens,
    collapsedTokens,
    spacedCollapsed: collapsedTokens.join(' '),
  };
}

const SAFE_WORDS_PATTERN = new RegExp(SAFE_WORDS.join('|'), 'g');

function scrubSafeWords(value: string): string {
  return value.replace(SAFE_WORDS_PATTERN, ' ');
}

const hasExtremismTerm = anyTermMatcher(SEVERE_TERM_LISTS.extremismCollapsed);
const EXTREMISM_COMPACT_PATTERN =
  /waff?ens{2,}|wpww|k{3,}(?:klan|member|fan|lover|pride|power)/;
const HATE_ALNUM_PATTERN =
  /jewsdid911|14words|6mill?ionwasntenough|hh88|88hh|1488hh|hh1488|siegheil88|heil88|death2(?:jews?|blacks?|gays?|muslims?|trans|women|men|america|israel|palestine)|(?:^|[^a-z])k{3,}(?:$|[^a-z])/;
const USERNAME_HATE_CODE_PATTERN = /(?:^|[^0-9])1488(?:$|[^0-9])/;
const hasSlurTerm = anyTermMatcher(SEVERE_TERM_LISTS.slursCollapsed);
const SLUR_COMPACT_PATTERN = /go{2,}ks?|tro{2,}ns?|tran{2,}(?:y|ies)/;
const SLUR_EUPHEMISM_PATTERN =
  /(?:^|[^a-z])n+(?:[\W_]*w+[o0]+r+d+|[\W_]*w+[\W_]*[o0]+[\W_]*r+[\W_]*d+(?:[s5])?(?:$|[^a-z]))/;
const hasExploitationTerm = anyTermMatcher(
  SEVERE_TERM_LISTS.exploitationCollapsed
);
const EXPLOITATION_COMPACT_PATTERN =
  /(?<![scdg])raping|cp(?:links|trade)|(?:sell|buy|trade)cp/;

const hasGroupHate = groupHateMatcher(COLLAPSED_GROUP_HATE_RULES);
const hasSpacedGroupHate = groupHateMatcher(SPACED_GROUP_HATE_RULES);

const hasTargetedAbuseTerm = anyTermMatcher(TARGETED_ABUSE_COLLAPSED_TERMS);
const TARGETED_ABUSE_COMPACT_PATTERN = /(?<!o)godie|kys\d*$|^kys/;

function hasBlockedToken(normalized: NormalizedText): boolean {
  for (const token of normalized.tokens) {
    if (SEVERE_TERM_LISTS.blockedTokens.has(token)) return true;
  }
  return normalized.tokens.some((token) => /^k{3,}$/.test(token));
}

function hasSlur(
  normalized: NormalizedText,
  safeCompact: string,
  safeCollapsed: string
): boolean {
  return (
    hasSlurTerm(safeCollapsed) ||
    SLUR_COMPACT_PATTERN.test(safeCompact) ||
    SLUR_EUPHEMISM_PATTERN.test(normalized.base)
  );
}

function hasHateSpeech(normalized: NormalizedText): boolean {
  const safeCompact = scrubSafeWords(normalized.compact);
  const safeCollapsed = scrubSafeWords(normalized.collapsed);
  if (
    hasExtremismTerm(safeCollapsed) ||
    EXTREMISM_COMPACT_PATTERN.test(safeCompact) ||
    HATE_ALNUM_PATTERN.test(normalized.compactAlnum) ||
    hasSlur(normalized, safeCompact, safeCollapsed) ||
    hasExploitationTerm(safeCollapsed) ||
    EXPLOITATION_COMPACT_PATTERN.test(safeCompact) ||
    hasBlockedToken(normalized)
  ) {
    return true;
  }
  return (
    hasSpacedGroupHate(normalized.spacedCollapsed) ||
    hasGroupHate(safeCollapsed)
  );
}

export function containsHateOrHarm(text: string): boolean {
  return hasHateSpeech(normalizeModerationText(text));
}

export function containsTargetedAbuse(text: string): boolean {
  const normalized = normalizeModerationText(text);
  const safeCompact = scrubSafeWords(normalized.compact);
  const safeCollapsed = scrubSafeWords(normalized.collapsed);
  if (
    hasTargetedAbuseTerm(safeCollapsed) ||
    TARGETED_ABUSE_COMPACT_PATTERN.test(safeCompact)
  ) {
    return true;
  }
  return (
    normalized.collapsedTokens.includes('kys') ||
    /(?:^|[^a-z])k[\W_]*y[\W_]*[s5](?:$|[^a-z])/i.test(text.normalize('NFKC'))
  );
}

export const hateSpeechCheck = predicateCheck({
  id: 'safety.hate-speech',
  version: 2,
  code: 'hate_speech',
  matches: containsHateOrHarm,
});

export const usernameHateCodeCheck = predicateCheck({
  id: 'safety.username-hate-code',
  version: 1,
  code: 'hate_speech',
  matches: (text) =>
    USERNAME_HATE_CODE_PATTERN.test(normalizeModerationText(text).compactAlnum),
});
