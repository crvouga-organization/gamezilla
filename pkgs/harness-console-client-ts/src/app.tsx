import type { HarnessConsolePorts } from '@pkgs/harness-console-shared-ts/ports';
import { Surface } from '@pkgs/ui-root-client-ts/surface';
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
    <NotebookStoreProvider
      {...(props.ports.notebookStore !== undefined
        ? { store: props.ports.notebookStore }
        : {})}
    >
      <Surface kind="canvas" grow>
        <ProductHarnessScreen
          state={session.state}
          nav={props.nav}
          onReload={session.reboot}
        />
      </Surface>
    </NotebookStoreProvider>
  );
}
