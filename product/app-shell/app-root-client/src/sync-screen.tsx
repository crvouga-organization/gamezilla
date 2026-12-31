import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import {
  OtherRefusedChanges,
  useOtherRefusedChanges,
} from '@product/app-env-client/refused-change-notice';
import { useServerNeed } from '@product/app-env-client/server-need';
import type { JSX } from '@solidjs/web';
import { SyncScreenView } from './sync-screen-view';
import { useSyncStatus } from './sync-status-context';

/** `/more/sync`: wires `SyncScreenView` to the sync engine. */
export function SyncScreen(): JSX.Element {
  const status = useSyncStatus();
  const engine = useSyncEngine();
  const changes = useOtherRefusedChanges();
  useServerNeed('sync-screen');
  return (
    <SyncScreenView
      status={status()}
      refusedCount={changes.refusals().length}
      refusedChanges={<OtherRefusedChanges changes={changes} />}
      onRetry={() => engine.refreshQueries().then(() => engine.getStatus())}
    />
  );
}
