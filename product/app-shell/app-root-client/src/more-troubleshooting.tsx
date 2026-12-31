import { useOptionalOriginAvailability } from '@platform/http-context-client/solid';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { useServerNeed } from '@product/app-env-client/server-need';
import { ConnectionDiagnostics } from '@product/ui-shell-client/tasks';
import type { JSX } from '@solidjs/web';
import { flush } from 'solid-js';
import { createConnectionCause } from './connection-copy';
import { ConnectionScreenView } from './connection-screen-view';
import { LanguageScope } from './language';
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
  useServerNeed('connection-screen');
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
      <LanguageScope>
        <ConnectionScreenView
          cause={cause()}
          lastSyncedAtMs={sync().lastSyncedAtMs}
          perfEnabled={enabled()}
          onNavigate={(href) => router.push(href)}
          onCheckAgain={async () => {
            await availability?.refresh();
            flush();
            return cause();
          }}
          onWorkOnline={() => setOffline(false)}
          onRefresh={refresh}
        />
      </LanguageScope>
    </ConnectionDiagnostics>
  );
}
