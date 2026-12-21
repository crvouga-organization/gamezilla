import { useOptionalOriginAvailability } from '@pkgs/http-client-client-ts/solid';
import { useSyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import { useRouter } from '@pkgs/ui-semantic-client-ts/semantic-navigation';
import { ConnectionDiagnostics } from '@pkgs/ui-shell-client-ts/tasks';
import type { JSX } from '@solidjs/web';
import { createConnectionCause } from './connection-copy';
import { ConnectionScreenView } from './connection-screen-view';
import { useOfflinePreference } from './offline-preference';
import { usePerfHudPreference } from './perf-hud-preference';
import { useSyncStatus } from './sync-status-context';

export default function MoreTroubleshootingScreen(): JSX.Element {
  const router = useRouter();
  const { enabled } = usePerfHudPreference();
  const { setOffline } = useOfflinePreference();
  const sync = useSyncStatus();
  const availability = useOptionalOriginAvailability();
  const engine = useSyncEngine();
  const refresh = async (): Promise<void> => {
    await Promise.all([
      availability?.refresh().catch(() => undefined),
      engine.refreshQueries(),
    ]);
  };
  const cause = createConnectionCause(() => {
    const status = sync();
    return (
      status.connection === 'connected' &&
      status.hasSynced &&
      status.online &&
      (status.lastError === null || status.lastError.length === 0)
    );
  });
  return (
    <ConnectionDiagnostics cause={cause()}>
      <ConnectionScreenView
        cause={cause()}
        lastSyncedAtMs={sync().lastSyncedAtMs}
        perfEnabled={enabled()}
        onNavigate={(href) => router.push(href)}
        onCheckAgain={() => {
          void availability?.refresh();
        }}
        onWorkOnline={() => setOffline(false)}
        onRefresh={refresh}
      />
    </ConnectionDiagnostics>
  );
}
