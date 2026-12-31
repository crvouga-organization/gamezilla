import { describe, expect, test } from 'bun:test';
import { isNamespacedKeyword } from '@platform/keyword-shared/keyword';
import {
  isKebabSegment,
  isNamespacePrefix,
} from '@platform/keyword-shared/keyword-grammar';

function namespaceOf(segments: number): string {
  return Array.from({ length: segments }, () => 'ab').join('.');
}

function keywordOf(length: number): string {
  const namespace = Array.from({ length: 3 }, () => 'a'.repeat(64)).join('.');
  return `${namespace}/${'b'.repeat(length - namespace.length - 1)}`;
}

describe('segments are lowercase kebab-case of bounded length', () => {
  test('a segment of exactly two characters is the shortest accepted', () => {
    expect(isKebabSegment('ab')).toBe(true);
  });

  test('a one-character segment is too short', () => {
    expect(isKebabSegment('a')).toBe(false);
  });

  test('a segment of sixty-four characters is the longest accepted', () => {
    expect(isKebabSegment('a'.repeat(64))).toBe(true);
    expect(isKebabSegment('a'.repeat(65))).toBe(false);
  });

  test('camel, snake and non-ASCII segments are rejected', () => {
    for (const segment of ['syncRejectedAt', 'foo_bar', 'тitle'])
      expect(isKebabSegment(segment)).toBe(false);
  });
});

describe('a namespace has at most sixteen segments and no empty segment', () => {
  test('sixteen namespace segments are accepted', () => {
    expect(isNamespacePrefix(namespaceOf(16))).toBe(true);
  });

  test('seventeen namespace segments are rejected', () => {
    expect(isNamespacePrefix(namespaceOf(17))).toBe(false);
  });

  test('a namespace with a leading, trailing or doubled dot is rejected', () => {
    for (const namespace of ['.todo', 'todo.', 'todo..title'])
      expect(isNamespacePrefix(namespace)).toBe(false);
  });
});

describe('a namespaced keyword has exactly one slash and stays within 256 characters', () => {
  test('product shapes are accepted', () => {
    for (const keyword of [
      'todo/title',
      'chess.puzzle/id',
      'room.wire.s2c/welcome',
    ])
      expect(isNamespacedKeyword(keyword)).toBe(true);
  });

  test('a keyword of exactly 256 characters is accepted and one more is rejected', () => {
    expect(keywordOf(256)).toHaveLength(256);
    expect(isNamespacedKeyword(keywordOf(256))).toBe(true);
    expect(isNamespacedKeyword(keywordOf(257))).toBe(false);
  });

  test('whitespace anywhere rejects the keyword', () => {
    for (const keyword of ['todo/title ', 'todo/title\n'])
      expect(isNamespacedKeyword(keyword)).toBe(false);
  });
});
