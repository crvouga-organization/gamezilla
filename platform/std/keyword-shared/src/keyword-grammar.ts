import { assert } from '@platform/assert-shared/singleton';

export const CLOJURE_KEBAB_SEGMENT = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

export const KEYWORD_SEGMENT_MIN_LENGTH = 2;

export const KEYWORD_SEGMENT_MAX_LENGTH = 64;

export const KEYWORD_NAMESPACE_MAX_SEGMENTS = 16;

export const KEYWORD_MAX_LENGTH = 256;

assert.ok(
  KEYWORD_SEGMENT_MIN_LENGTH <= KEYWORD_SEGMENT_MAX_LENGTH,
  'Tiger: KEYWORD_SEGMENT_MIN_LENGTH must not exceed KEYWORD_SEGMENT_MAX_LENGTH'
);
assert.ok(
  KEYWORD_NAMESPACE_MAX_SEGMENTS >= 1,
  'Tiger: KEYWORD_NAMESPACE_MAX_SEGMENTS must allow at least one namespace segment'
);
assert.ok(
  KEYWORD_MAX_LENGTH >=
    KEYWORD_SEGMENT_MIN_LENGTH + 1 + KEYWORD_SEGMENT_MIN_LENGTH,
  'Tiger: KEYWORD_MAX_LENGTH must fit a minimal valid key (prefix/local plus one slash)'
);

export const CLOJURE_NAMESPACED_KEYWORD_REGEX =
  /^(?!.*\s)(?:[a-z][a-z0-9]+(?:-[a-z0-9]+)*(?:\.[a-z][a-z0-9]+(?:-[a-z0-9]+)*)*)\/[a-z][a-z0-9]+(?:-[a-z0-9]+)*$/;

assert.ok(
  CLOJURE_NAMESPACED_KEYWORD_REGEX.test('todo/title'),
  'CLOJURE_NAMESPACED_KEYWORD_REGEX must match valid keywords'
);
assert.ok(
  !CLOJURE_NAMESPACED_KEYWORD_REGEX.test('todo/title '),
  'CLOJURE_NAMESPACED_KEYWORD_REGEX must not match invalid keywords'
);
assert.ok(
  !CLOJURE_NAMESPACED_KEYWORD_REGEX.test('todo/title\n'),
  'CLOJURE_NAMESPACED_KEYWORD_REGEX must not match invalid keywords'
);

export function isKebabSegment(seg: unknown): seg is string {
  return (
    typeof seg === 'string' &&
    seg.length >= KEYWORD_SEGMENT_MIN_LENGTH &&
    seg.length <= KEYWORD_SEGMENT_MAX_LENGTH &&
    CLOJURE_KEBAB_SEGMENT.test(seg)
  );
}

export function isNamespacePrefix(prefix: unknown): prefix is string {
  if (typeof prefix !== 'string' || prefix.length === 0) return false;
  const segments = prefix.split('.');
  if (segments.length > KEYWORD_NAMESPACE_MAX_SEGMENTS) return false;
  return segments.every(isKebabSegment);
}

export function isLocalName(name: unknown): name is string {
  return isKebabSegment(name);
}
