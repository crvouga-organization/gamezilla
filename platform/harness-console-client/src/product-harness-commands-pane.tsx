import type { ProductHarnessSession } from '@platform/harness-console-shared/ports';
import {
  Action,
  useOperation,
} from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Region, Section } from '@platform/ui-semantic-client/semantic-section';
import { Alert, Empty } from '@platform/ui-semantic-client/semantic-state';

import { For, Show } from 'solid-js';

export function ProductHarnessCommandsPane(props: {
  readonly session: ProductHarnessSession;
}) {
  const commands = () => props.session.listCommands();

  return (
    <Region purpose="commands">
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
    </Region>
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
    <Section purpose="executable">
      <Section purpose="summary">
        <Narrative purpose="outcome">{props.label}</Narrative>
        <Narrative purpose="command" meaning="inactive">
          {props.commandId}
        </Narrative>
      </Section>
      <Action scope="item" purpose="alternative" operation={mutation} />
    </Section>
  );
}
