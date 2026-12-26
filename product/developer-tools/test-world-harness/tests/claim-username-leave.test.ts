import { expect, test } from 'bun:test';
import type { Driver, DriverNode } from '@platform/ui-testing-shared/driver';
import { Handles } from '@product/test-ids-shared/handles';
import { leaveUsernameHandle } from '@product/test-world-harness/auth-actions';
import { unwired, unwiredDriver, unwiredDriverNode } from './unwired-driver';

// regression: claim-username-leaves-handle-before-back
test('claiming a username waits until the handle editor has closed', async () => {
  const taps: string[] = [];
  const waits: string[] = [];
  const state: { phase: 'handle' | 'leaving' | 'edit' } = { phase: 'handle' };
  const node = (id: string): DriverNode =>
    unwiredDriverNode({
      tap: async () => {
        taps.push(id);
        if (id !== Handles.profileUsernameCancel)
          throw new Error(`unexpected tap ${id}`);
        state.phase = 'leaving';
      },
      expect: {
        visible: async () => {
          waits.push(`${id}:visible`);
          if (id !== Handles.profileEditUsername)
            throw new Error(`unexpected visible ${id}`);
          expect(state.phase).toBe('edit');
        },
        hidden: async () => {
          waits.push(`${id}:hidden`);
          if (id !== Handles.profileUsernameCancel)
            throw new Error(`unexpected hidden ${id}`);
          expect(state.phase).toBe('leaving');
          state.phase = 'edit';
        },
        text: unwired,
      },
    });
  const ui: Driver = unwiredDriver({ get: node });
  await leaveUsernameHandle(ui);
  expect(taps).toEqual([Handles.profileUsernameCancel]);
  expect(waits).toEqual([
    `${Handles.profileUsernameCancel}:hidden`,
    `${Handles.profileEditUsername}:visible`,
  ]);
  expect(state.phase).toBe('edit');
});
