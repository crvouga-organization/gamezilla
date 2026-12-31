import type { Assert } from '@platform/assert-shared/assert';
import { assert } from '@platform/assert-shared/singleton';
import {
  isLocalName,
  isNamespacePrefix,
  KEYWORD_MAX_LENGTH,
  KEYWORD_NAMESPACE_MAX_SEGMENTS,
  KEYWORD_SEGMENT_MAX_LENGTH,
  KEYWORD_SEGMENT_MIN_LENGTH,
} from './keyword-grammar';

declare const KeywordBrand: unique symbol;

export type Keyword = string & { readonly [KeywordBrand]: 'keyword' };

export type JoinDot<T extends readonly string[]> = T extends readonly [
  infer First extends string,
  ...infer Rest extends readonly string[],
]
  ? Rest extends readonly []
    ? First
    : `${First}.${JoinDot<Rest>}`
  : string;

function isJoinedPrefixOf<const S extends readonly string[]>(
  value: string,
  segments: S
): value is JoinDot<S> {
  return value === segments.join('.');
}

function isAsciiKeywordCharset(key: string): boolean {
  for (let i = 0; i < key.length; i++) {
    const c = key.charCodeAt(i);
    if (c >= 97 && c <= 122) continue;
    if (c >= 48 && c <= 57) continue;
    if (c === 46) continue;
    if (c === 45) continue;
    if (c === 47) continue;
    return false;
  }
  return true;
}

const KNOWN_KEYWORDS_MAX = 4096;
const knownKeywords = new Set<string>();

function rememberKeyword(key: string): void {
  if (knownKeywords.size >= KNOWN_KEYWORDS_MAX) knownKeywords.clear();
  knownKeywords.add(key);
}

export function isNamespacedKeyword(key: unknown): key is Keyword {
  if (typeof key !== 'string') return false;
  if (knownKeywords.has(key)) return true;
  if (!isUncachedNamespacedKeyword(key)) return false;
  rememberKeyword(key);
  return true;
}

function isUncachedNamespacedKeyword(key: string): boolean {
  if (key.length === 0) return false;
  if (key.length > KEYWORD_MAX_LENGTH) return false;
  if (!isAsciiKeywordCharset(key)) return false;
  const slash = key.indexOf('/');
  if (slash <= 0) return false;
  if (slash !== key.lastIndexOf('/')) return false;
  const ns = key.slice(0, slash);
  const local = key.slice(slash + 1);
  return isNamespacePrefix(ns) && isLocalName(local);
}

export function asKeyword<const S extends string>(key: S): S & Keyword {
  assert.ok(
    isNamespacedKeyword(key),
    'Tiger: asKeyword requires a valid namespaced keyword',
    { key }
  );
  return key;
}

export function assertKeyword<const S extends string>(key: S): S & Keyword {
  return asKeyword(key);
}

export function assertKeywordRecord(
  a: Assert,
  record: Record<string, unknown>,
  label: string
): asserts record is Record<Keyword, unknown> {
  if (!a.isEnabled()) return;
  a.ok(
    record !== null && typeof record === 'object' && !Array.isArray(record),
    `${label} must be a plain record`
  );
  for (const key of Object.keys(record)) {
    a.ok(
      isNamespacedKeyword(key),
      `${label} contains a non-keyword key: must be a Clojure-style namespaced keyword`,
      { key }
    );
  }
}

export function asKeywordRecord<T>(
  record: Record<string, T>,
  label: string
): Record<Keyword, T> {
  assertKeywordRecord(assert, record, label);
  return record;
}

export function namespacePrefixOf(key: string): string | null {
  const slash = key.indexOf('/');
  if (slash <= 0) return null;
  if (slash !== key.lastIndexOf('/')) return null;
  return key.slice(0, slash);
}

export function assertNamespacePrefix(a: Assert, value: string): void {
  a.ok(
    isNamespacePrefix(value),
    `namespace prefix must be 1–${KEYWORD_NAMESPACE_MAX_SEGMENTS} dot-separated kebab segments, each ${KEYWORD_SEGMENT_MIN_LENGTH}–${KEYWORD_SEGMENT_MAX_LENGTH} chars (lowercase ASCII, single hyphens between alnum groups); no empty segments`
  );
}

export function assertLocalName(a: Assert, value: string): void {
  if (!a.isEnabled()) return;
  a.nonEmptyString(value, 'keyword local name must be non-empty');
  a.ok(!value.includes('/'), 'keyword local name must not contain /');
  a.ok(!value.includes('.'), 'keyword local name must not contain .');
  a.ok(
    isLocalName(value),
    `keyword local name must be kebab-case ASCII, ${KEYWORD_SEGMENT_MIN_LENGTH}–${KEYWORD_SEGMENT_MAX_LENGTH} chars (lowercase letter first, then alnum/hyphens; no leading/trailing/consecutive hyphens)`
  );
}

export function assertNamespacedKeyword(
  a: Assert,
  fullKey: string
): asserts fullKey is Keyword {
  a.ok(
    isNamespacedKeyword(fullKey),
    `keyword must be ASCII namespaced kebab-case, at most ${KEYWORD_MAX_LENGTH} chars, one '/', strict segment lengths`,
    { fullKey }
  );
}

export function joinKeywordSegments<const Segments extends readonly string[]>(
  ...segments: Segments
): JoinDot<Segments> {
  assert.ok(
    segments.length > 0,
    'joinKeywordSegments requires at least one segment'
  );
  for (const seg of segments) {
    assert.nonEmptyString(seg, 'each keyword segment must be non-empty');
    assertLocalName(assert, seg);
  }
  const prefix = segments.join('.');
  assert.ok(
    isJoinedPrefixOf(prefix, segments),
    'joined prefix must be the dot-join of the segments'
  );
  assertNamespacePrefix(assert, prefix);
  assert.ok(
    prefix.length <= KEYWORD_MAX_LENGTH - 1 - KEYWORD_SEGMENT_MIN_LENGTH,
    'Tiger: joined prefix leaves no room for slash and a minimal local segment'
  );
  return prefix;
}
