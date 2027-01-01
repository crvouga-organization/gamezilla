import { useOptionalOriginAvailability } from '@platform/http-context-client/solid';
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
  useServerNeed('connection-screen');
  const cause = createConnectionCause();
  return (
    <ConnectionDiagnostics cause={cause()}>
      <LanguageScope>
        <ConnectionScreenView
          cause={cause()}
          lastSyncedAtMs={sync().lastSyncedAtMs}
          perfEnabled={enabled()}
          onNavigate={(href) => router.push(href)}
          onCheckAgain={async () => {
            const current = cause();
            if (current === 'deviceOffline' || current === 'workingOffline')
              return current;
            await availability?.refresh();
            flush();
            return cause();
          }}
          onWorkOnline={() => setOffline(false)}
        />
      </LanguageScope>
    </ConnectionDiagnostics>
  );
}
