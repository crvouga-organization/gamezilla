const ALNUM_ORDER = '0123456789abcdefghijklmnopqrstuvwxyz';
const MIN_TYPO_LENGTH = 4;
const TWO_EDIT_LENGTH = 7;
const MIN_ID_PREFIX_LENGTH = 6;
const MIN_COLLAPSED_LENGTH = 3;

export type SearchableUserFields = {
  readonly userId: string;
  readonly username: string;
  readonly displayName?: string | null | undefined;
  readonly bio?: string | null | undefined;
  readonly city?: string | null | undefined;
  readonly region?: string | null | undefined;
  readonly country?: string | null | undefined;
  readonly locationLabel?: string | null | undefined;
  readonly playStyle?: string | null | undefined;
};

export function normalizeSearchQuery(raw: string): string {
  return raw.trim().replace(/^@+/, '').trim().toLowerCase();
}

export function userSearchHighlightQuery(raw: string): string {
  return raw.trim().replace(/^@+/, '').trim();
}

export function escapeLikePattern(raw: string): string {
  return raw.replace(/[!%_]/g, '!$&');
}

export function collapseSearchSeparators(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function alnumSegments(value: string): readonly string[] {
  return value
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((part) => part.length > 0);
}

export function canCollapseQuery(token: string): boolean {
  const collapsed = collapseSearchSeparators(token);
  if (collapsed.length < MIN_COLLAPSED_LENGTH) return false;
  if (!token.includes('_')) return true;
  return alnumSegments(token).length >= 2;
}

export function tokenizeSearchQuery(raw: string): readonly string[] {
  return tokenizeNormalized(normalizeSearchQuery(raw));
}

function tokenizeNormalized(normalized: string): readonly string[] {
  if (normalized.length === 0) return [];
  const rawTokens = normalized
    .split(/[\s,;/]+/)
    .map((part) => part.replace(/^@+/, ''))
    .filter((part) => part.length > 0);
  return rawTokens;
}

function nextAlnumUpperBound(prefix: string): string | null {
  for (let i = prefix.length - 1; i >= 0; i -= 1) {
    const idx = ALNUM_ORDER.indexOf(prefix.charAt(i));
    if (idx >= 0 && idx < ALNUM_ORDER.length - 1) {
      return `${prefix.slice(0, i)}${ALNUM_ORDER.charAt(idx + 1)}`;
    }
  }
  return null;
}

export function usernamePrefixBounds(
  query: string
): { readonly lower: string; readonly upper: string | null } | null {
  const match = /^[0-9a-z]+/.exec(normalizeSearchQuery(query));
  if (match === null) return null;
  const lower = match[0];
  return { lower, upper: nextAlnumUpperBound(lower) };
}

export function maxEditDistanceForLength(length: number): number {
  if (length >= TWO_EDIT_LENGTH) return 2;
  if (length >= MIN_TYPO_LENGTH) return 1;
  return 0;
}

export function typoAnchorChunks(token: string): readonly string[] {
  const clean = collapseSearchSeparators(token);
  const len = clean.length;
  if (len < MIN_TYPO_LENGTH) return [];
  if (len === MIN_TYPO_LENGTH) {
    const midSwap = `${clean.charAt(0)}${clean.charAt(2)}${clean.charAt(1)}${clean.charAt(3)}`;
    return [...new Set([clean.slice(0, 2), clean.slice(2, 4), midSwap])];
  }
  if (len < TWO_EDIT_LENGTH) {
    const half = Math.floor(len / 2);
    return [...new Set([clean.slice(0, half), clean.slice(len - half)])];
  }
  const third = Math.max(2, Math.floor(len / 3));
  const midStart = Math.floor((len - third) / 2);
  return [
    ...new Set([
      clean.slice(0, third),
      clean.slice(midStart, midStart + third),
      clean.slice(len - third),
    ]),
  ];
}

function initDistanceRow(cols: number): number[] {
  const row: number[] = [];
  for (let j = 0; j < cols; j += 1) row.push(j);
  return row;
}

type EditCellArgs = {
  readonly a: string;
  readonly b: string;
  readonly i: number;
  readonly j: number;
  readonly prev2: readonly number[];
  readonly prev: readonly number[];
  readonly curr: readonly number[];
};

function stepEditCell({ a, b, i, j, prev2, prev, curr }: EditCellArgs): number {
  const cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
  const del = (prev[j] ?? 0) + 1;
  const ins = (curr[j - 1] ?? 0) + 1;
  const sub = (prev[j - 1] ?? 0) + cost;
  let best = Math.min(del, ins, sub);
  if (
    i > 1 &&
    j > 1 &&
    a.charCodeAt(i - 1) === b.charCodeAt(j - 2) &&
    a.charCodeAt(i - 2) === b.charCodeAt(j - 1)
  ) {
    best = Math.min(best, (prev2[j - 2] ?? 0) + 1);
  }
  return best;
}

export function damerauLevenshtein(
  a: string,
  b: string,
  maxDist: number
): number {
  const lenA = a.length;
  const lenB = b.length;
  if (Math.abs(lenA - lenB) > maxDist) return maxDist + 1;
  if (a === b) return 0;
  let prev2 = initDistanceRow(lenB + 1);
  let prev = initDistanceRow(lenB + 1);
  for (let i = 1; i <= lenA; i += 1) {
    const curr: number[] = [i];
    let rowMin = i;
    for (let j = 1; j <= lenB; j += 1) {
      const value = stepEditCell({ a, b, i, j, prev2, prev, curr });
      curr.push(value);
      if (value < rowMin) rowMin = value;
    }
    if (rowMin > maxDist) return maxDist + 1;
    prev2 = prev;
    prev = curr;
  }
  return prev[lenB] ?? maxDist + 1;
}

function bestFuzzyDistance(needle: string, target: string): number | null {
  const maxDist = maxEditDistanceForLength(needle.length);
  if (maxDist === 0 || target.length === 0) return null;
  let best = damerauLevenshtein(needle, target, maxDist);
  if (target.length > needle.length) {
    const prefixEnd = Math.min(target.length, needle.length + maxDist);
    for (let end = Math.max(1, needle.length - 1); end <= prefixEnd; end++) {
      const dist = damerauLevenshtein(needle, target.slice(0, end), maxDist);
      if (dist < best) best = dist;
    }
  }
  return best <= maxDist ? best : null;
}

function bestWordFuzzyDistance(needle: string, text: string): number | null {
  const collapsed = collapseSearchSeparators(text);
  let best = bestFuzzyDistance(needle, collapsed);
  for (const word of alnumSegments(text)) {
    const dist = bestFuzzyDistance(needle, word);
    if (dist !== null && (best === null || dist < best)) best = dist;
  }
  return best;
}

type FieldWeights = {
  readonly exact: number;
  readonly prefix: number;
  readonly wordPrefix: number;
  readonly substring: number;
  readonly collapsedExact: number;
  readonly collapsedSub: number;
  readonly fuzzyOne: number;
  readonly fuzzyTwo: number;
};

const USERNAME_WEIGHTS: FieldWeights = {
  exact: 1000,
  prefix: 900,
  wordPrefix: 840,
  substring: 800,
  collapsedExact: 760,
  collapsedSub: 720,
  fuzzyOne: 380,
  fuzzyTwo: 320,
};

const DISPLAY_NAME_WEIGHTS: FieldWeights = {
  exact: 950,
  prefix: 680,
  wordPrefix: 650,
  substring: 620,
  collapsedExact: 610,
  collapsedSub: 590,
  fuzzyOne: 340,
  fuzzyTwo: 280,
};

const LOCATION_WEIGHTS: FieldWeights = {
  exact: 580,
  prefix: 550,
  wordPrefix: 530,
  substring: 500,
  collapsedExact: 490,
  collapsedSub: 470,
  fuzzyOne: 300,
  fuzzyTwo: 240,
};

const PLAY_STYLE_WEIGHTS: FieldWeights = {
  exact: 540,
  prefix: 500,
  wordPrefix: 500,
  substring: 460,
  collapsedExact: 460,
  collapsedSub: 440,
  fuzzyOne: 290,
  fuzzyTwo: 230,
};

const BIO_WEIGHTS: FieldWeights = {
  exact: 460,
  prefix: 450,
  wordPrefix: 440,
  substring: 410,
  collapsedExact: 400,
  collapsedSub: 390,
  fuzzyOne: 240,
  fuzzyTwo: 180,
};

function scoreCollapsedMatch(
  token: string,
  target: string,
  weights: FieldWeights
): number | null {
  if (!canCollapseQuery(token)) return null;
  const needle = collapseSearchSeparators(token);
  const hay = collapseSearchSeparators(target);
  if (hay.length === 0) return null;
  if (hay === needle) return weights.collapsedExact;
  if (hay.includes(needle)) return weights.collapsedSub;
  return null;
}

function scoreDirectTextMatch(
  token: string,
  targetLower: string,
  weights: FieldWeights
): number | null {
  if (targetLower === token) return weights.exact;
  if (targetLower.startsWith(token)) {
    const delta = Math.min(40, targetLower.length - token.length);
    return weights.prefix - delta;
  }
  const words = alnumSegments(targetLower);
  if (words.some((word) => word.startsWith(token))) return weights.wordPrefix;
  if (token.length >= MIN_COLLAPSED_LENGTH && targetLower.includes(token)) {
    return weights.substring;
  }
  return null;
}

function scoreFieldToken(
  token: string,
  rawTarget: string | null | undefined,
  weights: FieldWeights
): number | null {
  if (rawTarget === null || rawTarget === undefined) return null;
  const targetLower = rawTarget.trim().toLowerCase();
  if (targetLower.length === 0) return null;
  const direct = scoreDirectTextMatch(token, targetLower, weights);
  if (direct !== null) return direct;
  const collapsed = scoreCollapsedMatch(token, targetLower, weights);
  if (collapsed !== null) return collapsed;
  if (!canCollapseQuery(token)) return null;
  const fuzzy = bestWordFuzzyDistance(
    collapseSearchSeparators(token),
    targetLower
  );
  if (fuzzy === 1) return weights.fuzzyOne;
  if (fuzzy === 2) return weights.fuzzyTwo;
  return null;
}

function scoreUserIdToken(token: string, userId: string): number | null {
  const idLower = userId.trim().toLowerCase();
  if (idLower.length === 0) return null;
  if (idLower === token) return 980;
  if (token.length >= MIN_ID_PREFIX_LENGTH && idLower.startsWith(token)) {
    return 700;
  }
  return null;
}

function maxScore(scores: readonly (number | null)[]): number | null {
  let best: number | null = null;
  for (const value of scores) {
    if (value !== null && (best === null || value > best)) best = value;
  }
  return best;
}

function scoreSingleToken(
  token: string,
  candidate: SearchableUserFields
): number | null {
  return maxScore([
    scoreFieldToken(token, candidate.username, USERNAME_WEIGHTS),
    scoreUserIdToken(token, candidate.userId),
    scoreFieldToken(token, candidate.displayName, DISPLAY_NAME_WEIGHTS),
    scoreFieldToken(token, candidate.city, LOCATION_WEIGHTS),
    scoreFieldToken(token, candidate.region, LOCATION_WEIGHTS),
    scoreFieldToken(token, candidate.country, LOCATION_WEIGHTS),
    scoreFieldToken(token, candidate.locationLabel, LOCATION_WEIGHTS),
    scoreFieldToken(token, candidate.playStyle, PLAY_STYLE_WEIGHTS),
    scoreFieldToken(token, candidate.bio, BIO_WEIGHTS),
  ]);
}

export function scoreUserSearchMatch(
  query: string,
  candidate: SearchableUserFields
): number | null {
  const normalized = normalizeSearchQuery(query);
  return scoreTokens(normalized, tokenizeNormalized(normalized), candidate);
}

export function prepareUserSearch(query: string) {
  const normalized = normalizeSearchQuery(query);
  const tokens = tokenizeNormalized(normalized);
  return (candidate: SearchableUserFields) =>
    scoreTokens(normalized, tokens, candidate);
}

function scoreTokens(
  normalized: string,
  tokens: readonly string[],
  candidate: SearchableUserFields
): number | null {
  if (normalized.length === 0) return null;
  const wholeScore = scoreSingleToken(normalized, candidate);
  if (tokens.length <= 1) return wholeScore;
  let sum = 0;
  for (const token of tokens) {
    const tokenScore = scoreSingleToken(token, candidate);
    if (tokenScore === null) return wholeScore;
    sum += tokenScore;
  }
  const combined = Math.round(sum / tokens.length);
  return wholeScore === null ? combined : Math.max(wholeScore, combined);
}
