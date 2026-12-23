import type { HarnessConsolePorts } from '@platform/harness-console-shared/ports';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import type { JSX } from '@solidjs/web';
import type { HarnessConsoleNav } from './debugger-chrome';
import { NotebookStoreProvider } from './notebook-store-context';
import { ProductHarnessScreen } from './product-harness-screen';
import { useProductHarnessSession } from './use-product-harness-session';

export function HarnessConsoleApp(props: {
  readonly ports: HarnessConsolePorts;
  readonly nav: HarnessConsoleNav;
}): JSX.Element {
  const session = useProductHarnessSession(
    (opts) => props.ports.bootProductHarness(opts),
    () => true
  );

  return (
    <NotebookStoreProvider store={props.ports.notebookStore}>
      <Section purpose="application">
        <ProductHarnessScreen
          state={session.state}
          nav={props.nav}
          onReload={session.reboot}
        />
      </Section>
    </NotebookStoreProvider>
  );
}
