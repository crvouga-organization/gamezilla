import { describe, expect, test } from 'bun:test';
import type { Logger } from '@platform/logger-shared/logger';
import { createNoopLogger } from '@platform/logger-shared/logger';
import {
  decodePayload,
  encodePayload,
  PAYLOAD_MAX_BYTES,
} from '@platform/pubsub-shared/payload';
import { assertValidTopic, isValidTopic } from '@platform/pubsub-shared/topic';

const logger = createNoopLogger();

describe('assertValidTopic', () => {
  test('accepts simple and namespaced topics', () => {
    expect(() => assertValidTopic('sql-client')).not.toThrow();
    expect(() => assertValidTopic('user:abc-1')).not.toThrow();
    expect(() => assertValidTopic('a:B_c:9')).not.toThrow();
    expect(isValidTopic('a:B_c:9')).toBe(true);
  });

  test('rejects wildcards hierarchy and bad chars', () => {
    for (const t of ['a/b', 'a+b', 'a#b', 'Hello', '', 'x'.repeat(129)]) {
      expect(() => assertValidTopic(t)).toThrow();
      expect(isValidTopic(t)).toBe(false);
    }
  });
});

describe('payload codec', () => {
  test('round-trips', () => {
    expect(decodePayload(encodePayload({ a: 1 }), logger)).toEqual({ a: 1 });
  });

  test('rejects oversized', () => {
    expect(() => encodePayload('x'.repeat(PAYLOAD_MAX_BYTES))).toThrow();
  });

  test('malformed decode returns undefined and warns', () => {
    const warnings: string[] = [];
    const capturing: Logger = {
      ...createNoopLogger(),
      warn: (msg) => warnings.push(msg),
    };
    expect(decodePayload('{', capturing)).toBeUndefined();
    expect(warnings).toEqual(['malformed payload dropped']);
  });
});
