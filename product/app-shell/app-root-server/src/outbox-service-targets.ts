import type { Clock } from '@platform/clock-shared/types';
import type { ServiceRecorder } from '@platform/observability-shared/experience-metrics';
import type { WriteCaptureSnapshot } from '@platform/sync-engine-shared/write-capture';

const NOTICES_TABLE = 'notifications';

function deliveredNoticeCount(capture: WriteCaptureSnapshot): number {
  const rows = capture.images[NOTICES_TABLE] ?? [];
  return rows.filter((row) => row['active'] === true || row['active'] === 1)
    .length;
}

export function outboxServiceTargets(service: ServiceRecorder, clock: Clock) {
  return {
    claimed(eligibleAtMs: readonly number[]): void {
      const now = clock.now();
      for (const readyAt of eligibleAtMs)
        service.record('queued-work', Math.max(0, now - readyAt));
    },
    finished(result: {
      readonly processed: number;
      readonly exhausted: number;
    }): void {
      for (let i = 0; i < result.processed; i++)
        service.record('delivery-attempt', true);
      for (let i = 0; i < result.exhausted; i++)
        service.record('delivery-attempt', false);
    },
    noticesDelivered(
      dueAtMs: number | null,
      capture: WriteCaptureSnapshot
    ): void {
      const count = deliveredNoticeCount(capture);
      const waited =
        dueAtMs === null ? null : Math.max(0, clock.now() - dueAtMs);
      for (let i = 0; i < count; i++) service.record('notice', waited);
    },
  };
}

export type OutboxServiceTargets = ReturnType<typeof outboxServiceTargets>;
