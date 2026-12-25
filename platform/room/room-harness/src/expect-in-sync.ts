import { expect } from 'bun:test';
import type { SystemScript } from '@pkgs/deterministic-scenario-shared-ts/system-script';
import type { RoomHarness } from './harness';
import { inSync } from './observations';
import { recoverAll } from './room-actions';

const CONVERGE_STEP_MS = 25;
const CONVERGE_MAX_MS = 15_000;

export async function expectInSync(
  s: Pick<SystemScript<RoomHarness>, 'read' | 'apply' | 'until'>
): Promise<void> {
  await s.apply(recoverAll);
  await s.until(inSync, {
    stepMs: CONVERGE_STEP_MS,
    maxMs: CONVERGE_MAX_MS,
  });
  expect(await s.read(inSync)).toBe(true);
}
