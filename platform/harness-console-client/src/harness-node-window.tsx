import {
  coerceDebuggerView,
  viewsForKind,
} from '@platform/harness-console-shared/debugger-views';
import type { HarnessPanelRef } from '@platform/harness-console-shared/harness-windows';
import type { ProductHarnessSession } from '@platform/harness-console-shared/ports';
import { Investigations } from '@platform/ui-devtools-client/inspector';
import { TaskScope } from '@platform/ui-semantic-client/semantic-page';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Empty } from '@platform/ui-semantic-client/semantic-state';
import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo, Match, Show, Switch } from 'solid-js';
import type {
  HarnessConsoleNav,
  PaneNavHistoryMode,
  PaneNavPatch,
  PaneNavValue,
} from './debugger-chrome';
import { describeView } from './debugger-chrome';
import {
  ClientProductHarnessPanel,
  LoadBalancerProductHarnessPanel,
  PubSubProductHarnessPanel,
  RoomProductHarnessPanel,
  ServerProductHarnessPanel,
} from './product-harness-panel';

export type HarnessNodeWindowContext = {
  readonly session: Accessor<ProductHarnessSession>;
  readonly revision: Accessor<number>;
  readonly nav: Accessor<HarnessConsoleNav>;
  readonly keyboardPanel: Accessor<string | null>;
};

export type NodeWindowProps = {
  readonly panel: HarnessPanelRef;
  readonly context: HarnessNodeWindowContext;
};

function NodeGone(props: { readonly title: string }): JSX.Element {
  return (
    <Section purpose="gateway">
      <Empty
        scope="section"
        title="Not running"
        body={`${props.title} is not part of this session right now.`}
      />
    </Section>
  );
}

function ClientWindow(props: NodeWindowProps): JSX.Element {
  const actor = () => {
    props.context.revision();
    const session = props.context.session();
    return session.snapshotRestoring || props.panel.node === null
      ? undefined
      : session.clients.get(props.panel.node);
  };
  const epoch = () => {
    props.context.revision();
    return props.context.session().snapshotEpoch;
  };
  return (
    <TaskScope
      subject="embedded"
      active={props.context.keyboardPanel() === props.panel.id}
    >
      <Show when={actor()} fallback={<NodeGone title={props.panel.title} />}>
        {(found) => (
          <ClientProductHarnessPanel actor={found()} snapshotEpoch={epoch()} />
        )}
      </Show>
    </TaskScope>
  );
}

function NodeBody(
  props: NodeWindowProps & {
    readonly pane: PaneNavValue;
    readonly onPanePatch: (
      patch: PaneNavPatch,
      mode?: PaneNavHistoryMode
    ) => void;
  }
): JSX.Element {
  const session = () => props.context.session();
  const node = <T,>(nodes: ReadonlyMap<string, T>): T | undefined => {
    props.context.revision();
    return props.panel.node === null ? undefined : nodes.get(props.panel.node);
  };
  const gone = () => <NodeGone title={props.panel.title} />;
  return (
    <Switch>
      <Match when={props.panel.kind === 'lb'}>
        <LoadBalancerProductHarnessPanel
          session={session()}
          loadBalancer={session().loadBalancer}
          pane={props.pane}
        />
      </Match>
      <Match when={props.panel.kind === 'events'}>
        <PubSubProductHarnessPanel
          session={session()}
          pubsub={session().pubsub}
          pane={props.pane}
        />
      </Match>
      <Match when={props.panel.kind === 'server'}>
        <Show when={node(session().servers)} fallback={gone()}>
          {(server) => (
            <ServerProductHarnessPanel
              session={session()}
              node={server()}
              pane={props.pane}
              onPanePatch={props.onPanePatch}
            />
          )}
        </Show>
      </Match>
      <Match when={props.panel.kind === 'room'}>
        <Show when={node(session().rooms)} fallback={gone()}>
          {(room) => (
            <RoomProductHarnessPanel
              session={session()}
              room={room()}
              pane={props.pane}
            />
          )}
        </Show>
      </Match>
    </Switch>
  );
}

function NodeWindow(props: NodeWindowProps): JSX.Element {
  const views = () => viewsForKind(props.panel.kind);
  const view = createMemo(() =>
    coerceDebuggerView(
      props.panel.kind,
      props.context.nav().panes[props.panel.id]?.view
    )
  );
  const pane = createMemo((): PaneNavValue => ({ view: view() }));
  const patch = (next: PaneNavPatch, mode?: PaneNavHistoryMode): void => {
    props.context.nav().onPanePatch(props.panel.id, next, mode);
  };
  return (
    <Section purpose="workspace">
      <Investigations
        name={`${props.panel.title} views`}
        available={views()}
        describe={describeView}
        current={pane().view}
        visit={(id) => patch({ view: id })}
      />
      <NodeBody
        panel={props.panel}
        context={props.context}
        pane={pane()}
        onPanePatch={patch}
      />
    </Section>
  );
}

export function HarnessPanelView(props: NodeWindowProps): JSX.Element {
  return (
    <Show
      when={props.panel.kind === 'client'}
      fallback={<NodeWindow panel={props.panel} context={props.context} />}
    >
      <ClientWindow panel={props.panel} context={props.context} />
    </Show>
  );
}
