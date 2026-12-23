import { Handles } from '@product/test-ids-shared/handles';
import { deferredComponent } from '@platform/async-client/deferred-component';
import { useUnheardRefusals } from '@platform/sync-engine-client/use-unheard-refusals';
import type { WriteRefusal } from '@platform/sync-engine-client/write-outcome-reads';
import { Alerts } from '@platform/ui-semantic-client/semantic-state';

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
  { fallback: () => null }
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

/** Every unheard refusal no screen tells in context, each dismissible. */
export function OtherRefusedChanges(): JSX.Element {
  const changes = useRefusedChanges(
    (name) => !isRefusedChangeToldInContext(name)
  );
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
