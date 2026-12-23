import type { I18n } from '@lingui/core';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { HarnessConsoleApp } from '@pkgs/harness-console-client-ts/app';
import type { HarnessConsolePorts } from '@pkgs/harness-console-shared-ts/ports';
import { HttpClientProvider } from '@pkgs/http-client-client-ts/solid';
import { I18nProvider } from '@pkgs/lingui-solid-client-ts/runtime';
import { Application } from '@pkgs/ui-shell-client-ts/workspace-entry';
import { IdProvider } from '@pkgs/uuid-client-ts/solid';
import type { CreateId, Random } from '@pkgs/uuid-shared-ts/create-id';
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
      <HttpClientProvider
        value={{ fetch: (input, init) => props.env.ports.fetch(input, init) }}
      >
        <IdProvider createId={props.env.createId} random={props.env.random}>
          <I18nProvider i18n={props.env.i18n}>
            <ConsoleShell ports={props.env.ports} />
          </I18nProvider>
        </IdProvider>
      </HttpClientProvider>
    </ClockProvider>
  );
}
