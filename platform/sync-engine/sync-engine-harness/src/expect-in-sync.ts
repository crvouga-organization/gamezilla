import { expect } from 'bun:test';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import type { Run } from '@platform/test-runtime-shared/run-types';
import { recoverAll } from './regression-actions';
import type { SyncHarness } from './scenario-system';
import { inSync } from './sync-observations';

const drainKit = defineAction({
  name: 'drainKit',
  act: async (s: SyncHarness) => {
    await s.runtime.kit.drainUntilInSync();
  },
});

export async function expectInSync(s: Run<SyncHarness>): Promise<void> {
  await s.apply(recoverAll);
  await s.apply(drainKit);
  expect(await s.read(inSync)).toBe(true);
}
