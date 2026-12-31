import { setupI18n } from '@lingui/core';
import { DeviceFeedback } from '@platform/design-system-client/application-host';
import { I18nProvider } from '@platform/lingui-solid-client/runtime';
import { useClientEnv } from '@product/app-env-client/client-env-context';
import { compileInlineMessage } from '@product/app-root-shared/i18n-boot';
import { useOpening } from '@product/ui-shell-client/opening';
import type { JSX } from '@solidjs/web';
import { DevicePortsProvider } from './device-ports-context';
import { PerfRoot } from './perf-root';

/** Each mounted app owns its locale, including the shared frame above the route. */
export function LanguageHost(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const instance = setupI18n({ locale: 'en', messages: { en: {} } });
  instance.setMessagesCompiler(compileInlineMessage);
  return <I18nProvider i18n={instance}>{props.children}</I18nProvider>;
}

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
        <LanguageHost>
          <PerfRoot>{props.children}</PerfRoot>
        </LanguageHost>
      </DeviceFeedback>
    </DevicePortsProvider>
  );
}
