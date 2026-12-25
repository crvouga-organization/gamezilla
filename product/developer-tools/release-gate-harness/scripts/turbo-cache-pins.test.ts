// @io-wall-ok clock timers random network
import { describe, expect, test } from 'bun:test';
import { turboChildEnv } from '@platform/workspace-cli-harness/turbo-ci-run';
import {
  TURBO_API,
  TURBO_TEAM,
} from '@product/infra-secrets-shared/turbo-token';

describe('turbo-ci-run child env', () => {
  test('sets the Vercel TURBO_API and TURBO_TEAM when a token is present', () => {
    const env = turboChildEnv({ TURBO_TOKEN: 'tok' });
    expect(env['TURBO_API']).toBe(TURBO_API);
    expect(env['TURBO_TEAM']).toBe(TURBO_TEAM);
  });

  test('overrides any other remote cache in the environment', () => {
    const env = turboChildEnv({
      TURBO_TOKEN: 'tok',
      TURBO_API: 'https://cache.example',
      TURBO_TEAM: 'other',
    });
    expect(env['TURBO_API']).toBe(TURBO_API);
    expect(env['TURBO_TEAM']).toBe(TURBO_TEAM);
  });
});
