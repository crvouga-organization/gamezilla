import { useClientEnv } from '@libs/app-env-client-ts/client-env-context';
import { i18n } from '@libs/app-root-shared-ts/i18n-boot';
import { DeviceFeedback } from '@pkgs/design-system-client-ts/application-host';
import { I18nProvider } from '@pkgs/lingui-solid-client-ts/runtime';
import { useOpening } from '@pkgs/ui-shell-client-ts/opening';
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
