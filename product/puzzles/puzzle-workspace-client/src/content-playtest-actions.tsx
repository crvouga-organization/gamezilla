import { useLingui } from '@platform/lingui-solid-client/macro';
import {
  Action,
  type OperationLabels,
  useContinuation,
  useOperation,
} from '@platform/ui-semantic-client/semantic-action';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

type PlaytestActionsProps = {
  next?: boolean | undefined;
  again?: boolean | undefined;
  disabled: boolean;
  attemptId: string | null;
  onStart: () => Promise<void>;
  onOpen: (attemptId: string) => void;
};

function usePlaytestLabels(props: PlaytestActionsProps): OperationLabels {
  const { t } = useLingui();
  return {
    get idle() {
      if (props.attemptId !== null) return t`Start a new playtest`;
      return props.again === true && props.next !== true
        ? t`Playtest again`
        : t`Start playtest`;
    },
    get loading() {
      return t`Preparing…`;
    },
    get error() {
      return t`Couldn't start the playtest`;
    },
  };
}

export function ContentPlaytestActions(
  props: PlaytestActionsProps
): JSX.Element {
  const { t } = useLingui();
  const open = useContinuation();
  const start = useOperation({
    operation: () => props.onStart(),
    labels: usePlaytestLabels(props),
    onSuccess: open.resume,
    get disabled() {
      return props.disabled;
    },
  });
  const commands = () => (
    <>
      <Show when={props.attemptId}>
        {(attemptId) => (
          <Action
            scope={props.next ? 'workflow' : 'item'}
            purpose={props.next ? 'primary' : 'alternative'}
            label={t`Open playtest`}
            continuation={open}
            run={() => props.onOpen(attemptId())}
            dataSet={{ testid: 'content-open-playtest' }}
          />
        )}
      </Show>
      <Action
        scope={props.next ? 'workflow' : 'item'}
        purpose={
          props.next && props.attemptId === null ? 'primary' : 'alternative'
        }
        operation={start}
        dataSet={{ testid: 'content-start-playtest' }}
      />
    </>
  );
  return (
    <Show
      when={props.next}
      fallback={<Section purpose="actions">{commands()}</Section>}
    >
      {commands()}
    </Show>
  );
}
