import type { Timers } from '@platform/clock-shared/types';
import { HttpNetworkError } from '@platform/http-client-shared/http-network-error';
import {
  experienceEnabled,
  recordExperience,
} from '@platform/observability-shared/experience-metrics';
import type { LocalSyncStatusStore } from './local-sync-status';
import { SyncApiAuthError } from './sync-http-client';

function isHttpNetworkError(error: unknown): boolean {
  return (
    error instanceof HttpNetworkError ||
    (error instanceof Error && error.name === 'HttpNetworkError')
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export type SyncReachability = {
  readonly synced: () => void;
  readonly answered: () => void;
  readonly failed: (error: unknown) => void;
  readonly away: () => boolean;
  readonly stop: () => void;
};

function createOutage(args: {
  readonly timers?: Pick<Timers, 'setTimeout' | 'clearTimeout'>;
  readonly isOnline: () => boolean;
  readonly found: () => void;
}) {
  let away = false;
  const reconnect =
    args.timers === undefined
      ? null
      : createReconnectOutcome({
          timers: args.timers,
          isOnline: args.isOnline,
        });
  const reached = (): void => {
    if (!away) return;
    away = false;
    args.found();
  };
  return {
    away: () => away,
    reached,
    lost: (): void => {
      away = true;
      reconnect?.lost();
    },
    over: (): void => {
      reconnect?.inStep();
      reached();
    },
    stop: (): void => reconnect?.stop(),
  };
}

export function createSyncReachability(args: {
  readonly status: LocalSyncStatusStore;
  readonly isOnline: () => boolean;
  readonly now: () => number;
  readonly timers?: Pick<Timers, 'setTimeout' | 'clearTimeout'>;
  readonly troubleBegan: () => void;
  readonly lost: () => void;
  readonly found: () => void;
}): SyncReachability {
  let unanswered = 0;
  const outage = createOutage(args);
  const unreachable = (error: unknown): boolean => {
    if (!isHttpNetworkError(error)) return false;
    if (unanswered === 0) args.troubleBegan();
    unanswered += 1;
    return !args.status.status.getSnapshot().hasSynced || unanswered > 1;
  };
  return {
    synced: () => {
      unanswered = 0;
      outage.over();
      args.status.patch({
        connection: 'connected',
        online: args.isOnline(),
        hasSynced: true,
        lastSyncedAtMs: args.now(),
        lastError: null,
        upgradeRequired: false,
      });
    },
    answered: () => {
      unanswered = 0;
      if (!outage.away()) return;
      outage.reached();
      const { upgradeRequired } = args.status.status.getSnapshot();
      args.status.patch({ online: args.isOnline() && !upgradeRequired });
    },
    failed: (error) => {
      const upgradeRequired =
        error instanceof SyncApiAuthError &&
        error.reason === 'upgrade_required';
      const lost = unreachable(error);
      args.status.patch({
        lastError: errorMessage(error),
        ...(upgradeRequired || lost ? { online: false } : {}),
        ...(upgradeRequired ? { upgradeRequired: true } : {}),
      });
      if (lost) {
        outage.lost();
        args.lost();
      }
    },
    away: outage.away,
    stop: outage.stop,
  };
}

export function createPendingChangeTiming(now: () => number) {
  let sendableAt: number | null = null;
  const waiting = new Map<string, number>();
  return {
    blocked(): void {
      sendableAt = null;
      waiting.clear();
    },
    sendable(): void {
      sendableAt = now();
    },
    sending(
      rows: readonly { readonly id: string; readonly created_at: string }[]
    ): void {
      if (sendableAt === null) return;
      for (const row of rows) {
        if (waiting.has(row.id)) continue;
        const made = Date.parse(row.created_at);
        waiting.set(
          row.id,
          Number.isFinite(made) ? Math.max(sendableAt, made) : sendableAt
        );
      }
    },
    acknowledged(ids: readonly string[]): void {
      const at = now();
      for (const id of ids) {
        const from = waiting.get(id);
        if (from === undefined) continue;
        waiting.delete(id);
        recordExperience('pending-change', Math.max(0, at - from));
      }
    },
    drained(): void {
      sendableAt = null;
      waiting.clear();
    },
  };
}

export const RECONNECT_GIVE_UP_MS = 60_000;

export function createReconnectOutcome(args: {
  readonly timers: Pick<Timers, 'setTimeout' | 'clearTimeout'>;
  readonly isOnline: () => boolean;
}) {
  let timer: unknown;
  const settle = (outcome: boolean | null): void => {
    if (timer === undefined) return;
    args.timers.clearTimeout(timer);
    timer = undefined;
    if (outcome !== null) recordExperience('reconnect-outcome', outcome);
  };
  return {
    lost(): void {
      if (timer !== undefined || !args.isOnline() || !experienceEnabled())
        return;
      timer = args.timers.setTimeout(() => {
        timer = undefined;
        if (args.isOnline()) recordExperience('reconnect-outcome', false);
      }, RECONNECT_GIVE_UP_MS);
    },
    inStep(): void {
      settle(true);
    },
    stop(): void {
      settle(null);
    },
  };
}
