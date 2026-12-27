import { expect, test } from 'bun:test';
import { HTTP_FAULTS } from '@platform/sync-engine-harness/catalog';
import { createBoundaryFaultController } from '@platform/sync-engine-harness/edge-faults';
import { isSyncStep } from '@platform/sync-engine-harness/sync-step';

test('independent routes can fail in either order without losing the earlier arm', () => {
  for (const fault of HTTP_FAULTS) {
    if (!('route' in fault) || fault.route !== 'query') continue;
    const arms = createBoundaryFaultController();
    const other = { ...fault, route: 'mutations' as const };
    arms.armHttpFault('c1', fault);
    arms.armHttpFault('c1', other);
    expect(arms.takeHttpFault('c1', fault.kind, 'mutations')).toEqual(other);
    expect(arms.takeHttpFault('c1', fault.kind, 'mutations')).toBeUndefined();
    expect(arms.takeHttpFault('c1', fault.kind, 'query')).toEqual(fault);
  }
});

test('every HTTP arm is replayable and consumed once on the selected device', () => {
  const arms = createBoundaryFaultController();
  for (const fault of HTTP_FAULTS) {
    expect(isSyncStep({ action: 'armHttpFault', args: ['c1', fault] })).toBe(
      true
    );
    arms.armHttpFault('c1', fault);
    expect(arms.takeHttpFault('c2', fault.kind)).toBeUndefined();
    expect(arms.takeHttpFault('c1', fault.kind)).toEqual(fault);
    expect(arms.takeHttpFault('c1', fault.kind)).toBeUndefined();
  }
});
