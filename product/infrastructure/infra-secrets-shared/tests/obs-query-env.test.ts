import { describe, expect, test } from 'bun:test';
import {
  fillUnsetEnv,
  OBS_QUERY_KEYS,
  productionQueryRequested,
  queryKeysUnset,
  takeEnvFlag,
} from '@product/infra-secrets-shared/obs-query-env';

describe('production query credentials', () => {
  test('a production trace source or platform query asks for query credentials', () => {
    expect(productionQueryRequested(['person', '--source', 'prod'])).toBe(true);
    expect(productionQueryRequested(['platform', '--service', 'example'])).toBe(
      true
    );
    expect(productionQueryRequested(['production-diagnostics'])).toBe(true);
    expect(productionQueryRequested(['last', '--source', 'local'])).toBe(false);
    expect(productionQueryRequested(['last', '--source=prod'])).toBe(true);
    expect(productionQueryRequested(['last'])).toBe(false);
    expect(
      productionQueryRequested(['last', '--source', '.observability'])
    ).toBe(false);
  });

  test('fills missing archive and database keys and leaves an owner url and a set key alone', () => {
    const env: Record<string, string | undefined> = {
      S3_SECRET_ACCESS_KEY: 'already',
      DATABASE_URL: 'postgresql://owner:secret@db/neondb',
    };
    fillUnsetEnv(
      env,
      new Map([
        ['S3_ACCESS_KEY_ID', 'key-id'],
        ['S3_SECRET_ACCESS_KEY', 'replacement'],
        ['S3_BUCKET', 'objects'],
        ['S3_ENDPOINT', 'https://objects.example'],
        ['S3_REGION', 'auto'],
        ['OBS_READONLY_DATABASE_URL', 'postgresql://obs_read:secret@db/neondb'],
        ['DATABASE_URL', 'postgresql://owner:other@db/neondb'],
      ]),
      OBS_QUERY_KEYS
    );
    expect(env['S3_ACCESS_KEY_ID']).toBe('key-id');
    expect(env['S3_SECRET_ACCESS_KEY']).toBe('already');
    expect(env['S3_BUCKET']).toBe('objects');
    expect(env['OBS_READONLY_DATABASE_URL']).toContain('obs_read');
    expect(env['DATABASE_URL']).toContain('owner:secret');
    expect(queryKeysUnset(env, OBS_QUERY_KEYS)).toEqual([]);
  });

  test('names the query keys that are still unset', () => {
    expect(
      queryKeysUnset({ S3_BUCKET: 'objects', S3_REGION: ' ' }, OBS_QUERY_KEYS)
    ).toEqual([
      'S3_ACCESS_KEY_ID',
      'S3_SECRET_ACCESS_KEY',
      'S3_ENDPOINT',
      'S3_REGION',
      'OBS_READONLY_DATABASE_URL',
    ]);
  });
});

describe('the environment a query reads', () => {
  test('--env names it and is taken out of what the CLI sees', () => {
    expect(
      takeEnvFlag([
        'errors',
        '--since',
        '1d',
        '--source',
        'prod',
        '--env',
        'dev',
      ])
    ).toEqual({
      env: 'dev',
      argv: ['errors', '--since', '1d', '--source', 'prod'],
    });
    expect(takeEnvFlag(['errors', '--env=prd', '--json'])).toEqual({
      env: 'prd',
      argv: ['errors', '--json'],
    });
  });

  test('without --env the arguments pass through and production is read', () => {
    expect(takeEnvFlag(['last', '--source', 'prod'])).toEqual({
      env: undefined,
      argv: ['last', '--source', 'prod'],
    });
    expect(takeEnvFlag(['last', '--env', '--json'])).toEqual({
      env: undefined,
      argv: ['last', '--json'],
    });
  });
});
