import { isOpenInSafariTab } from '@platform/device-client/wall-web-device';
import { useOptionalTts } from '@platform/tts-client/solid';
import {
  usePathname,
  useRouter,
} from '@platform/ui-semantic-client/semantic-navigation';
import { useDeviceNotices } from '@product/app-module-client/device-notices-slot';
import { APP_VERSION } from '@product/app-root-shared/app-metadata';
import {
  bugReportsOf,
  requestBugReport,
} from '@product/feedback-client/request-bug-report';
import { useCan } from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import type { JSX } from '@solidjs/web';
import { type Accessor, createSignal, onCleanup } from 'solid-js';
import { LanguageScope } from './language';
import { useOfflinePreference } from './offline-preference';
import { SettingsScreenView } from './settings-screen-view';
import { createConnectivity } from './use-connectivity';
import { installOffer } from './wall-install-offer';
import { offlinePlayStatus } from './wall-offline-play';

type Source<T> = { state(): T; subscribe(listener: () => void): () => void };

function useBugReporting<T>(
  source: Source<T> | undefined,
  absent: T
): Accessor<T> {
  const [value, setValue] = createSignal<{ readonly current: T }>({
    current: source ? source.state() : absent,
  });
  if (source) {
    onCleanup(source.subscribe(() => setValue({ current: source.state() })));
  }
  return () => value().current;
}

/** `/more`: wires `SettingsScreenView` to preferences and permissions. */
export function SettingsScreen(): JSX.Element {
  const router = useRouter();
  const pathname = usePathname();
  const companion = useOptionalTts();
  const connectivity = createConnectivity();
  const canViewBilling = useCan(PERMISSION.billingView);
  const { offline, setOffline } = useOfflinePreference();
  const [canInstall, setCanInstall] = createSignal(installOffer.available());
  onCleanup(
    installOffer.subscribe(() => setCanInstall(installOffer.available()))
  );
  const DeviceNotices = useDeviceNotices();
  const bugReports = bugReportsOf();
  const bugReport = useBugReporting(bugReports?.controller, null);
  return (
    <LanguageScope active={pathname() === '/more'}>
      <SettingsScreenView
        offlinePlay={offlinePlayStatus()}
        install={
          canInstall()
            ? installOffer.prompt
            : isOpenInSafariTab()
              ? 'share'
              : undefined
        }
        companion={companion?.progress()}
        repairCompanion={companion?.repair}
        notices={<DeviceNotices />}
        offline={offline()}
        connectivity={connectivity.status()}
        canViewBilling={canViewBilling()}
        version={APP_VERSION}
        bugReportsWaiting={bugReport()?.waiting ?? 0}
        onReportBug={() => requestBugReport()}
        onOfflineChange={setOffline}
        onNavigate={(href) => router.push(href)}
      />
    </LanguageScope>
  );
}
