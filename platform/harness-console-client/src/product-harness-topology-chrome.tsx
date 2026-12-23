import type { ProductHarnessSession } from '@platform/harness-console-shared/ports';
import {
  Action,
  Command,
  useOutcome,
} from '@platform/ui-semantic-client/semantic-action';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Empty } from '@platform/ui-semantic-client/semantic-state';
import { Signal } from '@platform/ui-semantic-client/semantic-status';
import { Surface } from '@platform/ui-semantic-client/semantic-surface';
import { createSignal, For, Show } from 'solid-js';
import { InspectorRow } from './inspector-row';
import { createLiveReading } from './live-reading';

type NodeRow = {
  readonly id: string;
  readonly kind: 'client' | 'server';
};

function NodeRowView(props: {
  readonly row: NodeRow;
  readonly busy: boolean;
  readonly onRemove: (row: NodeRow) => void;
}) {
  return (
    <InspectorRow
      label={props.row.id}
      leading={<Signal event={props.row.kind} />}
      trailing={
        <Command
          intent="remove-instance"
          label={`Remove ${props.row.id}`}
          disabled={props.busy}
          run={() => props.onRemove(props.row)}
        />
      }
    />
  );
}

function useTopologyRows(session: () => ProductHarnessSession) {
  return createLiveReading(() => {
    const live = session();
    return {
      read: (): readonly NodeRow[] => [
        ...[...live.clients.keys()].map((id) => ({
          id,
          kind: 'client' as const,
        })),
        ...[...live.servers.keys()].map((id) => ({
          id,
          kind: 'server' as const,
        })),
      ],
      subscribe: (listener) => live.subscribe(listener),
    };
  });
}

function TopologyAddButtons(props: {
  readonly busy: boolean;
  readonly onAddClient: () => void;
  readonly onAddServer: () => void;
}) {
  return (
    <Section purpose="heading">
      <Action
        purpose="alternative"
        scope="item"
        label="Add client"
        disabled={props.busy}
        run={props.onAddClient}
      />
      <Action
        purpose="alternative"
        scope="item"
        label="Add server"
        disabled={props.busy}
        run={props.onAddServer}
      />
    </Section>
  );
}

function TopologyNodeList(props: {
  readonly rows: readonly NodeRow[];
  readonly busy: boolean;
  readonly onRemove: (row: NodeRow) => void;
}) {
  return (
    <Show
      when={props.rows.length > 0}
      fallback={
        <Empty
          scope="section"
          title="No clients and no servers"
          body="Add a client to use the app, and a server to answer it."
        />
      }
    >
      <Section purpose="unit">
        <For each={props.rows}>
          {(row) => (
            <NodeRowView
              row={row}
              busy={props.busy}
              onRemove={props.onRemove}
            />
          )}
        </For>
      </Section>
    </Show>
  );
}

export function ProductHarnessTopologySurface(props: {
  readonly session: ProductHarnessSession;
  readonly open: boolean;
  readonly onClose: () => void;
}) {
  const report = useOutcome();
  const [busy, setBusy] = createSignal(false);
  const rows = useTopologyRows(() => props.session);

  const run = (work: () => Promise<unknown>, failed: string): void => {
    setBusy(true);
    void work()
      .catch((err: unknown) => {
        const reason = err instanceof Error ? err.message : String(err);
        report({ result: 'failed', message: `${failed}: ${reason}` });
      })
      .finally(() => setBusy(false));
  };

  const remove = (row: NodeRow): void => {
    run(
      () =>
        row.kind === 'client'
          ? props.session.removeClient(row.id)
          : props.session.removeServer(row.id),
      `Couldn't remove ${row.id}`
    );
  };

  return (
    <>
      <Surface
        purpose="commands"
        visible={props.open}
        onClose={props.onClose}
        title="Instances"
        name="Harness instances"
        taskId="product-harness-topology"
      >
        <Section purpose="chapter">
          <TopologyAddButtons
            busy={busy()}
            onAddClient={() =>
              run(() => props.session.addClient(), "Couldn't add a client")
            }
            onAddServer={() =>
              run(() => props.session.addServer(), "Couldn't add a server")
            }
          />
          <TopologyNodeList rows={rows()} busy={busy()} onRemove={remove} />
        </Section>
      </Surface>
    </>
  );
}
