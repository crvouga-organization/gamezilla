import { DeviceFeedback } from '@platform/design-system-client/application-host';
import { I18nProvider } from '@platform/lingui-solid-client/runtime';
import { useClientEnv } from '@product/app-env-client/client-env-context';
import { i18n } from '@product/app-root-shared/i18n-boot';
import { useOpening } from '@product/ui-shell-client/opening';
import type { JSX } from '@solidjs/web';
import { DevicePortsProvider } from './device-ports-context';
import { PerfRoot } from './perf-root';

export function AppShellProvider(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const env = useClientEnv();
  const opening = useOpening();
  return (
    <DevicePortsProvider network={env.network} devMenu={env.devMenu}>
      <DeviceFeedback
        audio={env.audio}
        haptics={env.haptics}
        opening={opening.quietActivity}
      >
        <I18nProvider i18n={i18n}>
          <PerfRoot>{props.children}</PerfRoot>
        </I18nProvider>
      </DeviceFeedback>
    </DevicePortsProvider>
  );
}
