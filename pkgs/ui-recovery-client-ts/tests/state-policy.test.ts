import { expect, test } from 'bun:test';
import { launchPolicy } from '../src/state-policy';

test('delayed launches use a status while failed launches announce an alert', () => {
  expect(launchPolicy('failed', 'A').role).toBe('alert');
  expect(launchPolicy('delayed', 'A').role).toBe('status');
  expect(launchPolicy('failed', 'A').name).toBe('A failed to start');
  expect(launchPolicy('delayed', 'A').name).toBe('A is taking longer to open');
});
