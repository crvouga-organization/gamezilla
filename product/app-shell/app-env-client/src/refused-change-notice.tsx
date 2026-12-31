import { deferredComponent } from '@platform/async-client/deferred-component';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { useUnheardRefusals } from '@platform/sync-engine-client/use-unheard-refusals';
import type { WriteRefusal } from '@platform/sync-engine-client/write-outcome-reads';
import { Alert, Alerts } from '@platform/ui-semantic-client/semantic-state';
import { Handles } from '@product/test-ids-shared/handles';

import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo, createSignal, For, Show } from 'solid-js';

import { isRefusedChangeToldInContext } from './refused-changes-told-in-context';

export type RefusedChanges = {
  readonly refusals: Accessor<readonly WriteRefusal[]>;
  readonly dismiss: (refusal: WriteRefusal) => void;
};

export function useRefusedChanges(
  tells: (mutationName: string | null) => boolean,
  toldElsewhere: (code: string) => boolean = () => false
): RefusedChanges {
  const unheard = useUnheardRefusals();
  const [dismissed, setDismissed] = createSignal<ReadonlySet<string>>(
    new Set()
  );
  const refusals = createMemo(() =>
    unheard
      .refusals()
      .filter(
        (refusal) =>
          tells(refusal.mutationName) &&
          !toldElsewhere(refusal.code) &&
          !dismissed().has(refusal.mutationId)
      )
  );
  return {
    refusals,
    dismiss: (refusal) => {
      setDismissed((prev) => new Set([...prev, refusal.mutationId]));
      void unheard.acknowledge(refusal);
    },
  };
}

export const RefusedChangeCard = deferredComponent(
  () => import('./refused-change-card'),
  'RefusedChangeCard',
  { fallback: () => null, whenMissing: 'arrive-later' }
);

/** The oldest unheard refusal among `mutations`, or nothing. */
export function RefusedChangeNotice(props: {
  readonly mutations: readonly string[];
  readonly toldElsewhere?: readonly string[] | undefined;
}): JSX.Element {
  const changes = useRefusedChanges(
    (name) => name !== null && props.mutations.includes(name),
    (code) => props.toldElsewhere?.includes(code) === true
  );
  return (
    <Alerts
      scope="page"
      lifetime="event"
      dataSet={{ testid: Handles.refusedChangesHere }}
    >
      <Show when={changes.refusals()[0]} keyed>
        {(refusal) => (
          <RefusedChangeCard
            refusal={refusal}
            onDismiss={() => changes.dismiss(refusal)}
          />
        )}
      </Show>
    </Alerts>
  );
}

export function useOtherRefusedChanges(): RefusedChanges {
  return useRefusedChanges((name) => !isRefusedChangeToldInContext(name));
}

/** Share the same dismissals with the Sync summary when it is present. */
export function OtherRefusedChanges(
  props: { readonly changes?: RefusedChanges } = {}
): JSX.Element {
  const changes = props.changes ?? useOtherRefusedChanges();
  return (
    <Alerts
      scope="page"
      lifetime="event"
      dataSet={{ testid: Handles.refusedChangesElsewhere }}
    >
      <For each={changes.refusals()}>
        {(refusal) => (
          <RefusedChangeCard
            refusal={refusal}
            onDismiss={() => changes.dismiss(refusal)}
          />
        )}
      </For>
    </Alerts>
  );
}

/** Answers for a dialog whose code did not arrive: the page stays as it is, and opening it again asks for it again. */
export function UnopenedDialog(props: {
  readonly visible?: boolean | undefined;
  readonly onClose: () => void;
  readonly onRetry: () => void;
}): JSX.Element {
  const { t } = useLingui();
  const asked = (): boolean => props.visible !== false;
  createSteadyEffect(asked, (now, before) => {
    if (now && before === false) props.onRetry();
  });
  return (
    <Show when={asked()}>
      <Alerts
        scope="page"
        lifetime="event"
        dataSet={{ testid: 'unopened-dialog' }}
      >
        <Alert
          cause="offline"
          action={{
            label: t`Try again`,
            run: () => props.onRetry(),
            dataSet: { testid: 'unopened-dialog-retry' },
          }}
          onDismiss={() => props.onClose()}
        >
          {t`Couldn’t open this. Check your connection and try again.`}
        </Alert>
      </Alerts>
    </Show>
  );
}
