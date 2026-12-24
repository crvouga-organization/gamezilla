import type { LayoutStabilityMonitor } from '@platform/layout-stability-shared/layout-stability';
import { recordLayoutObservation } from '@platform/observability-shared/web-vital';

const TEST_ID = /#\S*/g;

export function reportLayoutStability(args: {
  readonly monitor: LayoutStabilityMonitor;
  readonly now: () => number;
  readonly createId: () => string;
  readonly record?: typeof recordLayoutObservation;
}): void {
  const record = args.record ?? recordLayoutObservation;
  const reading = args.monitor.read();
  if (reading.status === 'unmeasured')
    record(
      { status: 'unmeasured', reason: reading.reason },
      args.createId(),
      args.now
    );
  args.monitor.subscribe((shift) =>
    record(
      {
        status: 'shifted',
        value: shift.value,
        element: (shift.sources[0]?.element ?? 'unknown').replace(TEST_ID, ''),
        state: shift.state,
        trigger: shift.trigger ?? 'none',
      },
      args.createId(),
      args.now
    )
  );
}
