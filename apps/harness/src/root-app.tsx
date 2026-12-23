import type { I18n } from '@lingui/core';
import { ClockProvider } from '@platform/clock-client/solid';
import { HarnessConsoleApp } from '@platform/harness-console-client/app';
import type { HarnessConsolePorts } from '@platform/harness-console-shared/ports';
import { HttpClientProvider } from '@platform/http-client-client/solid';
import { I18nProvider } from '@platform/lingui-solid-client/runtime';
import { Application } from '@platform/ui-shell-client/workspace-entry';
import { IdProvider } from '@platform/uuid-client/solid';
import type { CreateId, Random } from '@platform/uuid-shared/create-id';
import type { JSX } from '@solidjs/web';
import {
  ConsoleChromeProvider,
  useConsoleChrome,
} from './console-chrome-context';
import { useConsoleNav } from './use-console-nav';

export type ConsoleEnv = {
  readonly ports: HarnessConsolePorts;
  readonly createId: CreateId;
  readonly random: Random;
  readonly i18n: I18n;
};

function ConsoleBody(props: {
  readonly ports: HarnessConsolePorts;
}): JSX.Element {
  const nav = useConsoleChrome();
  return (
    <HarnessConsoleApp
      ports={props.ports}
      nav={{
        show: nav.state.show,
        panes: nav.state.panes,
        onShow: (show, mode) => nav.patch({ show }, mode),
        onPanePatch: (id, patch, mode = 'push') =>
          nav.patch({ pane: { id, patch } }, mode),
      }}
    />
  );
}

function ConsoleShell(props: {
  readonly ports: HarnessConsolePorts;
}): JSX.Element {
  const nav = useConsoleNav();
  return (
    <ConsoleChromeProvider value={nav}>
      <Application>
        <ConsoleBody ports={props.ports} />
      </Application>
    </ConsoleChromeProvider>
  );
}

export function RootApp(props: { readonly env: ConsoleEnv }): JSX.Element {
  return (
    <ClockProvider
      clock={props.env.ports.clock}
      timers={props.env.ports.timers}
    >
      <HttpClientProvider value={{ fetch: props.env.ports.fetch }}>
        <IdProvider createId={props.env.createId} random={props.env.random}>
          <I18nProvider i18n={props.env.i18n}>
            <ConsoleShell ports={props.env.ports} />
          </I18nProvider>
        </IdProvider>
      </HttpClientProvider>
    </ClockProvider>
  );
}
