import { expect, test } from 'bun:test';
import { RetryableQueryError } from '@pkgs/sync-engine-shared-ts/define-query';
import {
  BLOB_REFUSAL_MESSAGES,
  BlobRefusedError,
  blobRefusal,
  isBlobRefusalCode,
  isMutationError,
  mutationErrorToFailure,
} from '@pkgs/sync-engine-shared-ts/failures';
import { MutationError } from '@pkgs/sync-engine-shared-ts/mutations-types';
import { LocalWriteReplay } from '@pkgs/sync-engine-shared-ts/predicted-write';
import {
  emptyObjectSchema,
  InvalidQueryParams,
  parseParamsSync,
  parseStandardSchema,
  schemaIssuesToFailures,
} from '@pkgs/sync-engine-shared-ts/standard-schema';
import type { StandardSchemaV1 } from '@standard-schema/spec';

test('BlobRefusedError validates code and preserves message', () => {
  const err = new BlobRefusedError('blob_too_large');
  expect(err.name).toBe('BlobRefusedError');
  expect(err.code).toBe('blob_too_large');
  expect(err.message).toBe(BLOB_REFUSAL_MESSAGES.blob_too_large);
  expect(isBlobRefusalCode('blob_empty')).toBe(true);
  expect(isBlobRefusalCode('unknown_code')).toBe(false);
  expect(blobRefusal('blob_corrupt')).toEqual({
    code: 'blob_corrupt',
    message: BLOB_REFUSAL_MESSAGES.blob_corrupt,
  });
});

test('MutationError, mutationErrorToFailure, RetryableQueryError and LocalWriteReplay', () => {
  const plain = new MutationError('FORBIDDEN', 'denied');
  const withMeta = new MutationError('CONFLICT', 'stale', { version: 2 });
  expect(isMutationError(plain)).toBe(true);
  expect(isMutationError(new Error('other'))).toBe(false);
  expect(mutationErrorToFailure(plain, 'updatePost')).toEqual({
    rule: 'updatePost',
    code: 'FORBIDDEN',
    message: 'denied',
  });
  expect(mutationErrorToFailure(withMeta, 'updatePost')).toEqual({
    rule: 'updatePost',
    code: 'CONFLICT',
    message: 'stale',
    meta: { version: 2 },
  });

  const retry = new RetryableQueryError('OVERLOADED', 250, 'try again');
  expect(retry.name).toBe('RetryableQueryError');
  expect(retry.code).toBe('OVERLOADED');
  expect(retry.retryAfterMs).toBe(250);
  expect(() => new RetryableQueryError('', 10, 'bad')).toThrow();
  expect(() => new RetryableQueryError('CODE', -1, 'bad')).toThrow();

  const replay = new LocalWriteReplay();
  expect(replay.name).toBe('LocalWriteReplay');
});

test('InvalidQueryParams formats message and rejects empty inputs', () => {
  const err = new InvalidQueryParams('listGames', 'limit must be positive');
  expect(err.name).toBe('InvalidQueryParams');
  expect(err.message).toContain('listGames');
  expect(err.message).toContain('limit must be positive');
  expect(() => new InvalidQueryParams('', 'detail')).toThrow();
  expect(() => new InvalidQueryParams('q', '')).toThrow();
});

test('emptyObjectSchema accepts objects/nullish and rejects arrays', async () => {
  expect(await parseStandardSchema(emptyObjectSchema, {})).toEqual({
    ok: true,
    value: {},
  });
  expect(await parseStandardSchema(emptyObjectSchema, undefined)).toEqual({
    ok: true,
    value: {},
  });
  expect(await parseStandardSchema(emptyObjectSchema, { extra: 1 })).toEqual({
    ok: true,
    value: {},
  });
  const bad = await parseStandardSchema(emptyObjectSchema, ['nope']);
  expect(bad.ok).toBe(false);
});

test('parseStandardSchema supports async schemas and schemaIssuesToFailures maps blob codes and paths', async () => {
  const asyncSchema: StandardSchemaV1<unknown, string> = {
    '~standard': {
      version: 1,
      vendor: 'test',
      validate(value) {
        return Promise.resolve(
          typeof value === 'string'
            ? { value }
            : { issues: [{ message: 'expected string' }] }
        );
      },
    },
  };
  expect(await parseStandardSchema(asyncSchema, 'ok')).toEqual({
    ok: true,
    value: 'ok',
  });
  const failures = schemaIssuesToFailures(
    [{ message: 'blob_empty', path: ['file'] }, { message: 'too short' }],
    'uploadAvatar'
  );
  expect(failures).toEqual([
    {
      rule: 'uploadAvatar',
      code: 'blob_empty',
      message: BLOB_REFUSAL_MESSAGES.blob_empty,
      meta: { path: ['file'] },
    },
    {
      rule: 'uploadAvatar',
      code: 'INVALID_ARGS',
      message: 'too short',
    },
  ]);
});

test('parseParamsSync returns parsed value and throws InvalidQueryParams on async or invalid input', () => {
  expect(parseParamsSync({ name: 'plain' }, { a: 1 })).toEqual({ a: 1 });
  expect(
    parseParamsSync({ name: 'empty', params: emptyObjectSchema }, {})
  ).toEqual({});
  expect(() =>
    parseParamsSync({ name: 'empty', params: emptyObjectSchema }, 42)
  ).toThrow(InvalidQueryParams);

  const asyncSchema: StandardSchemaV1<unknown, unknown> = {
    '~standard': {
      version: 1,
      vendor: 'test',
      validate(value) {
        return Promise.resolve({ value });
      },
    },
  };
  expect(() =>
    parseParamsSync({ name: 'asyncQ', params: asyncSchema }, {})
  ).toThrow(InvalidQueryParams);
});
