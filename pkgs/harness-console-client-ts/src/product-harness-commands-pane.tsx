import type { ProductHarnessSession } from '@pkgs/harness-console-shared-ts/ports';
import { ScrollView } from '@pkgs/ui-root-client-ts/scroll-view';
import { Action, useOperation } from '@pkgs/ui-root-client-ts/semantic-action';
import { Alert } from '@pkgs/ui-root-client-ts/semantic-alert';
import { Narrative } from '@pkgs/ui-root-client-ts/semantic-content';
import { Empty } from '@pkgs/ui-root-client-ts/semantic-state';
import { StackVertical } from '@pkgs/ui-root-client-ts/stack';
import { Surface } from '@pkgs/ui-root-client-ts/surface';

import { For, Show } from 'solid-js';

export function ProductHarnessCommandsPane(props: {
  readonly session: ProductHarnessSession;
}) {
  const commands = () => props.session.listCommands();

  return (
    <ScrollView grow padding="md" gap="md">
      <Alert severity="neutral">
        {
          'Faults, partitions, clock skew and snapshots live in the command palette (⌘K).'
        }
      </Alert>
      <Show
        when={commands().length > 0}
        fallback={
          <Empty
            scope="section"
            title="No host commands"
            body="Register harness commands from the host boot."
          />
        }
      >
        <For each={commands()}>
          {(cmd) => (
            <CommandRow
              session={props.session}
              commandId={cmd.id}
              label={cmd.label}
            />
          )}
        </For>
      </Show>
    </ScrollView>
  );
}

function CommandRow(props: {
  readonly session: ProductHarnessSession;
  readonly commandId: string;
  readonly label: string;
}) {
  const mutation = useOperation({
    operation: async () => {
      await props.session.runCommand(props.commandId);
    },
    labels: {
      idle: 'Run',
      loading: 'Running…',
      get success() {
        return `Ran ${props.label}`;
      },
      get error() {
        return `Couldn't run ${props.label}`;
      },
    },
  });

  return (
    <Surface
      kind="panel"
      direction="horizontal"
      align="center"
      gap="md"
      padding="md"
    >
      <StackVertical grow gap="xs">
        <Narrative purpose="outcome">{props.label}</Narrative>
        <Narrative purpose="command" meaning="inactive">
          {props.commandId}
        </Narrative>
      </StackVertical>
      <Action scope="item" purpose="alternative" operation={mutation} />
    </Surface>
  );
}
