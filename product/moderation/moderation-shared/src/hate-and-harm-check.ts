import { predicateCheck } from '@platform/text-safety-shared/check';

import {
  GROUP_HATE_TERMS,
  SAFE_WORDS,
  SEVERE_TERM_LISTS,
  TARGETED_ABUSE_COLLAPSED_TERMS,
} from './hate-and-harm-terms';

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

const EXTREMISM_COLLAPSED_PATTERN = new RegExp(
  SEVERE_TERM_LISTS.extremismCollapsed.join('|')
);
const EXTREMISM_COMPACT_PATTERN =
  /waff?ens{2,}|wpww|k{3,}(?:klan|member|fan|lover|pride|power)/;
const HATE_ALNUM_PATTERN =
  /jewsdid911|14words|6mill?ionwasntenough|hh88|88hh|1488hh|hh1488|siegheil88|heil88|death2(?:jews?|blacks?|gays?|muslims?|trans|women|men|america|israel|palestine)|(?:^|[^a-z])k{3,}(?:$|[^a-z])/;
const USERNAME_HATE_CODE_PATTERN = /(?:^|[^0-9])1488(?:$|[^0-9])/;
const SLUR_COLLAPSED_PATTERN = new RegExp(
  SEVERE_TERM_LISTS.slursCollapsed.join('|')
);
const SLUR_COMPACT_PATTERN = /go{2,}ks?|tro{2,}ns?|tran{2,}(?:y|ies)/;
const SLUR_EUPHEMISM_PATTERN =
  /(?:^|[^a-z])n+(?:[\W_]*w+[o0]+r+d+|[\W_]*w+[\W_]*[o0]+[\W_]*r+[\W_]*d+(?:[s5])?(?:$|[^a-z]))/;
const EXPLOITATION_COLLAPSED_PATTERN = new RegExp(
  SEVERE_TERM_LISTS.exploitationCollapsed.join('|')
);
const EXPLOITATION_COMPACT_PATTERN =
  /(?<![scdg])raping|cp(?:links|trade)|(?:sell|buy|trade)cp/;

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

const GROUP_HATE_COLLAPSED_PATTERNS: readonly RegExp[] = [
  new RegExp(
    `(?:${PROTECTED_GROUP})${GROUP_COPULA}(?:${DEROGATORY_PREDICATE})`
  ),
  new RegExp(`(?:${PROTECTED_GROUP})${GROUP_COPULA_BEFORE_E}evil`),
  new RegExp(`(?:${PROTECTED_GROUP})i(?:${S_DEROGATORY_PREDICATE})`),
  new RegExp(`(?:${PROTECTED_GROUP})(?:${HOSTILE_GROUP_SUFFIX})`),
  new RegExp(
    '(?:blacks?|whites?)(?:sucks?|stinks?|shoulddie|mustdie|nedtodie|deservetodie)'
  ),
  new RegExp(
    `(?:${HOSTILE_GROUP_PREFIX})${GROUP_MODIFIER}(?:${PROTECTED_GROUP})`
  ),
  new RegExp(`(?:${DEROGATORY_GROUP_ADJECTIVE})(?:${PROTECTED_GROUP})`),
  new RegExp(
    `(?:${CONTEXTUAL_GROUPS})(?:are|shouldbe|mustbe)(?:${DEROGATORY_PREDICATE})`
  ),
  new RegExp(`(?:${CONTEXTUAL_GROUPS})(?:ar|shouldb|mustb)evil`),
  new RegExp(
    `(?:ihate|kilal|murderal|deathto|burnal|gasal|fuckal|anti)(?:${CONTEXTUAL_GROUPS})(?:$|[^a-z])`
  ),
  new RegExp(`no(?:${PROTECTED_GROUP}|${CONTEXTUAL_GROUPS})alowed`),
  /deathto(?:america|israel|palestine|europe|thewest|west)/,
];

const GROUP_R_SPACED_PATTERN = new RegExp(
  `\\b(?:${PROTECTED_GROUP}|${CONTEXTUAL_GROUPS})\\s+r\\s+(?:${DEROGATORY_PREDICATE})\\b`
);

const TARGETED_ABUSE_COLLAPSED_PATTERN = new RegExp(
  TARGETED_ABUSE_COLLAPSED_TERMS.join('|')
);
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
    SLUR_COLLAPSED_PATTERN.test(safeCollapsed) ||
    SLUR_COMPACT_PATTERN.test(safeCompact) ||
    SLUR_EUPHEMISM_PATTERN.test(normalized.base)
  );
}

function hasHateSpeech(normalized: NormalizedText): boolean {
  const safeCompact = scrubSafeWords(normalized.compact);
  const safeCollapsed = scrubSafeWords(normalized.collapsed);
  if (
    EXTREMISM_COLLAPSED_PATTERN.test(safeCollapsed) ||
    EXTREMISM_COMPACT_PATTERN.test(safeCompact) ||
    HATE_ALNUM_PATTERN.test(normalized.compactAlnum) ||
    hasSlur(normalized, safeCompact, safeCollapsed) ||
    EXPLOITATION_COLLAPSED_PATTERN.test(safeCollapsed) ||
    EXPLOITATION_COMPACT_PATTERN.test(safeCompact) ||
    hasBlockedToken(normalized)
  ) {
    return true;
  }
  if (GROUP_R_SPACED_PATTERN.test(normalized.spacedCollapsed)) return true;
  return GROUP_HATE_COLLAPSED_PATTERNS.some((pattern) =>
    pattern.test(safeCollapsed)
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
    TARGETED_ABUSE_COLLAPSED_PATTERN.test(safeCollapsed) ||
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
