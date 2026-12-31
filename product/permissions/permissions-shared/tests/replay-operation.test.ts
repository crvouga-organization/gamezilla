import { expect, test } from 'bun:test';
import type { Mutation } from '@platform/sync-engine-shared/mutations-types';
import { replayOperation } from '@product/permissions-shared/server';
import * as z from 'zod';

test('replaying a server-execution mutation is refused', () => {
  const serverMutation: Mutation<{ readonly label: string }> = {
    name: 'serverOnly',
    execution: 'server',
    args: z.object({ label: z.string() }),
    result: z.object({}),
    expiresAfterMs: 1_000,
  };
  expect(() =>
    replayOperation(serverMutation, () => ({ label: 'ok' }))
  ).toThrow('Replay requires a replicated mutation');
});
