import { useTimers } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import sql from '@platform/sql-shared/sql';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { useDeviceId } from '@product/auth-client/use-device-id';
import { closeEndedOpenSessionsMutation } from '@product/spaces-shared/close-stopped-open-sessions-mutation';
import { useOptionalLocalSoloSpaces } from './local-solo-spaces';

type StoppedSessionRow = {
  readonly space_id: string;
};

function serverStoppedSpaceIds(
  rows: readonly StoppedSessionRow[],
  localSoloSpaces: ReturnType<typeof useOptionalLocalSoloSpaces>
): string {
  if (localSoloSpaces === null) {
    return rows.map((row) => row.space_id).join(' ');
  }
  if (!localSoloSpaces.ready()) return '';
  return rows
    .filter((row) => !localSoloSpaces.isLocal(row.space_id))
    .map((row) => row.space_id)
    .join(' ');
}

export function ReconcileStoppedOpenSessions(): null {
  const { paintReady } = useSyncEngine();
  const deviceId = useDeviceId();
  const mutationClient = useMutationClient();
  const timers = useTimers();
  const localSoloSpaces = useOptionalLocalSoloSpaces();
  const runningRef = { current: false };
  const query = createQuery(() =>
    paintReady()
      ? sql<StoppedSessionRow>`
          SELECT o.space_id
          FROM spaces_open_sessions AS o
          INNER JOIN spaces AS s ON s.id = o.space_id
          WHERE o.deleted_at IS NULL
            AND o.device_id = ${deviceId()}
            AND (s.stopped_at IS NOT NULL OR s.ended_at IS NOT NULL)
        `
      : sql<StoppedSessionRow>`
          SELECT space_id FROM spaces_open_sessions WHERE false
        `
  );

  const ended = (): string =>
    paintReady() && !query.isLoading()
      ? serverStoppedSpaceIds(query.rows(), localSoloSpaces)
      : '';
  createSteadyEffect(ended, (spaces) => {
    if (spaces === '' || runningRef.current) return;
    runningRef.current = true;
    let cancelled = false;
    const timeoutId = timers.setTimeout(() => {
      if (cancelled) return;
      void mutationClient
        .mutate(closeEndedOpenSessionsMutation, {})
        .finally(() => {
          if (!cancelled) runningRef.current = false;
        });
    }, 0);
    return () => {
      cancelled = true;
      timers.clearTimeout(timeoutId);
      runningRef.current = false;
    };
  });

  return null;
}
