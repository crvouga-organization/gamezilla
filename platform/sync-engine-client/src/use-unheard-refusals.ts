import { acknowledgeWriteRejectionMutation } from '@platform/sync-engine-shared/acknowledge-write-rejection';
import type { MutateResult } from '@platform/sync-engine-shared/mutations-types';
import { type Accessor, createSignal, onCleanup } from 'solid-js';
import { useMutationClient } from './mutation-client-context';
import { useSyncEngineInstance } from './sync-engine-context';
import type { WriteRefusal } from './write-outcome-reads';

export type UnheardRefusals = {
  readonly refusals: Accessor<readonly WriteRefusal[]>;
  readonly acknowledge: (refusal: WriteRefusal) => Promise<MutateResult>;
};

export function useUnheardRefusals(): UnheardRefusals {
  const engine = useSyncEngineInstance();
  const client = useMutationClient();
  const subscription = engine.unheardRefusals();
  const [refusals, setRefusals] = createSignal<readonly WriteRefusal[]>(
    subscription.getSnapshot()
  );
  onCleanup(
    subscription.subscribe(() => setRefusals(subscription.getSnapshot()))
  );
  return {
    refusals,
    acknowledge: (refusal) =>
      client.mutate(acknowledgeWriteRejectionMutation, {
        mutationId: refusal.mutationId,
      }),
  };
}
