import {
  HARNESS_APP_VIEW,
  type HarnessPanelRef,
  harnessEmulatorPanelId,
} from '@platform/harness-console-shared/harness-windows';
import type {
  ProductHarnessEmulatorElement,
  ProductHarnessSession,
} from '@platform/harness-console-shared/ports';
import { InspectSession } from '@platform/ui-devtools-client/inspector';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  InteractionHost,
  TaskScope,
} from '@platform/ui-semantic-client/semantic-page';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Failure, Loading } from '@platform/ui-semantic-client/semantic-state';
import { TaskSearch, useFindTask } from '@platform/ui-shell-client/tasks';
import {
  PreviewShell,
  type PreviewShellProps,
} from '@platform/ui-shell-client/workspace-entry';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createMemo,
  createSignal,
  Match,
  Show,
  Switch,
  untrack,
} from 'solid-js';
import type { HarnessConsoleNav } from './debugger-chrome';
import { HarnessHome, type HarnessHomeTool } from './harness-home';
import {
  type HarnessNodeWindowContext,
  HarnessPanelView,
} from './harness-node-window';
import { ProductHarnessSnapshotSurface } from './product-harness-snapshot-chrome';
import { ProductHarnessTopologySurface } from './product-harness-topology-chrome';
import { useHarnessView } from './use-harness-view';
import type { ProductHarnessSessionState } from './use-product-harness-session';

export function ProductHarnessScreen(props: {
  readonly state: ProductHarnessSessionState;
  readonly nav: HarnessConsoleNav;
  readonly onReload: () => void;
}) {
  const readyState = () =>
    props.state.status === 'ready' ? props.state : null;
  return (
    <Switch>
      <Match when={props.state.status === 'error'}>
        <CenteredState>
          <Failure
            scope="page"
            title="Failed to boot harness"
            body={props.state.status === 'error' ? props.state.error : ''}
            retry={{ label: 'Reload', onClick: props.onReload }}
          />
        </CenteredState>
      </Match>
      <Match when={readyState() === null}>
        <CenteredState>
          <Loading scope="page" caption="Booting harness…" />
        </CenteredState>
      </Match>
      <Match when={readyState()}>
        {(state) => (
          <InteractionHost scope="application">
            <ReadyProductHarnessScreen
              session={state().session}
              nav={props.nav}
            />
          </InteractionHost>
        )}
      </Match>
    </Switch>
  );
}

function CenteredState(props: { readonly children: JSX.Element }) {
  return <Section purpose="gateway">{props.children}</Section>;
}

type HarnessControls = 'nodes' | 'snapshots';

type EmulatorView = {
  readonly id: string;
  readonly title: string;
  readonly from: string | (() => ProductHarnessEmulatorElement);
};

function emulatorViews(session: ProductHarnessSession): EmulatorView[] {
  return session.emulators.flatMap((emulator) => {
    const from = emulator.dashboardUrl ?? emulator.open;
    return from === undefined
      ? []
      : [
          {
            id: harnessEmulatorPanelId(emulator.id),
            title: emulator.title,
            from,
          },
        ];
  });
}

function EmulatorDashboard(props: {
  readonly emulator: EmulatorView;
}): JSX.Element {
  return (
    <InspectSession
      name={props.emulator.title}
      source="emulator"
      connect={props.emulator.from}
    />
  );
}

type HarnessContextFor = (
  keyboardPanel: Accessor<string | null>
) => HarnessNodeWindowContext;

function nodeApps(
  panels: readonly HarnessPanelRef[],
  contextFor: HarnessContextFor
): PreviewShellProps['apps'] {
  return panels.map((panel) => ({
    id: panel.id,
    label: panel.title,
    content: (preview: { readonly active: boolean }) => (
      <HarnessPanelView
        panel={panel}
        context={contextFor(() => (preview.active ? panel.id : null))}
      />
    ),
  }));
}

function dashboardApps(
  dashboards: readonly EmulatorView[]
): PreviewShellProps['apps'] {
  return dashboards.map((emulator) => ({
    id: emulator.id,
    label: emulator.title,
    content: () => <EmulatorDashboard emulator={emulator} />,
  }));
}

function ReadyProductHarnessScreen(props: {
  readonly session: ProductHarnessSession;
  readonly nav: HarnessConsoleNav;
}) {
  const emulators = () => emulatorViews(props.session);
  const view = useHarnessView(
    () => props.session,
    () => props.nav,
    () => emulators().map((e) => e.id)
  );
  const context: HarnessContextFor = (keyboardPanel) => ({
    session: () => props.session,
    revision: view.revision,
    nav: () => props.nav,
    keyboardPanel,
  });
  const nodes = untrack(view.panels);
  const dashboards = untrack(emulators);
  const fixedIds = new Set([...nodes, ...dashboards].map((item) => item.id));
  const extraPanels = () =>
    view.panels().filter((panel) => !fixedIds.has(panel.id));
  const extraEmulators = createMemo(() => {
    view.revision();
    return emulators().filter((item) => !fixedIds.has(item.id));
  });
  const apps: PreviewShellProps['apps'] = [
    ...nodeApps(nodes, context),
    ...dashboardApps(dashboards),
    {
      id: 'instances',
      label: 'Instances',
      content: (preview) => (
        <SessionInspector
          session={props.session}
          context={context(() => (preview.active ? props.nav.show : null))}
          panels={extraPanels()}
          emulators={extraEmulators()}
          show={view.show}
          active={preview.active}
        />
      ),
    },
  ];
  const wanted = untrack(view.shownId);
  return (
    <PreviewShell
      apps={apps}
      initial={wanted && fixedIds.has(wanted) ? wanted : 'instances'}
    />
  );
}

function SessionInspector(props: {
  readonly session: ProductHarnessSession;
  readonly context: HarnessNodeWindowContext;
  readonly panels: readonly HarnessPanelRef[];
  readonly emulators: readonly EmulatorView[];
  readonly show: (id: string) => void;
  readonly active: boolean;
}) {
  const [controls, setControls] = createSignal<HarnessControls | null>(null);
  const commands = createMemo(() => {
    props.context.revision();
    return props.session.listPaletteCommands();
  });
  const selected = () =>
    props.panels.find((panel) => panel.id === props.context.nav().show);
  const dashboard = () =>
    props.emulators.find((item) => item.id === props.context.nav().show);
  return (
    <TaskScope
      subject="console"
      active={props.active && selected()?.kind !== 'client'}
    >
      <Show when={selected() || dashboard()}>
        <Action
          purpose="alternative"
          label="Instances"
          run={() => props.show(HARNESS_APP_VIEW)}
        />
      </Show>
      <Switch
        fallback={
          <SessionTools
            panels={props.panels}
            emulators={props.emulators}
            onShow={props.show}
            onOpen={setControls}
          />
        }
      >
        <Match when={selected()} keyed>
          {(panel) => (
            <HarnessPanelView panel={panel} context={props.context} />
          )}
        </Match>
        <Match when={dashboard()} keyed>
          {(item) => <EmulatorDashboard emulator={item} />}
        </Match>
      </Switch>
      <SessionOverlays
        session={props.session}
        controls={controls()}
        onClose={() => setControls(null)}
      />
      <TaskSearch subject="console" tasks={commands()} />
    </TaskScope>
  );
}

function SessionOverlays(props: {
  readonly session: ProductHarnessSession;
  readonly controls: HarnessControls | null;
  readonly onClose: () => void;
}) {
  return (
    <>
      <ProductHarnessTopologySurface
        session={props.session}
        open={props.controls === 'nodes'}
        onClose={props.onClose}
      />
      <ProductHarnessSnapshotSurface
        session={props.session}
        open={props.controls === 'snapshots'}
        onClose={props.onClose}
      />
    </>
  );
}

function SessionTools(
  props: Omit<Parameters<typeof HarnessHome>[0], 'onOpen'> & {
    readonly onOpen: (tool: Exclude<HarnessHomeTool, 'commands'>) => void;
  }
) {
  const findTask = useFindTask();
  return (
    <HarnessHome
      panels={props.panels}
      emulators={props.emulators}
      onShow={props.onShow}
      onOpen={(tool) => {
        if (tool === 'commands') findTask();
        else props.onOpen(tool);
      }}
    />
  );
}
