import { createSteadyEffect } from '@platform/clock-client/steady';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { useMutationFeedback } from '@platform/sync-engine-client/use-mutation-feedback';
import { acknowledgeWriteRejectionMutation } from '@platform/sync-engine-shared/acknowledge-write-rejection';
import { claimUsernameMutation } from '@product/profile-shared/claim-username-mutation';
import { type Accessor, createMemo, onCleanup } from 'solid-js';
import type { UsernameChange } from './username-change-feedback-view';

export function useUsernameChange(): Accessor<UsernameChange | null> {
  const feedback = useMutationFeedback(claimUsernameMutation.name);
  const engine = useSyncEngine();
  return createMemo((): UsernameChange | null => {
    if (feedback()?.status === 'pending') {
      return { status: 'pending', online: engine.status().online };
    }
    return null;
  });
}

export function useUsernameFormChange(
  submittedId: Accessor<string | null | undefined>
): {
  readonly change: Accessor<UsernameChange | null>;
  readonly acknowledgeRefusal: () => void;
} {
  const feedback = useMutationFeedback(claimUsernameMutation.name);
  const engine = useSyncEngine();
  const mutationClient = useMutationClient();
  let acknowledgedId: string | null = null;

  const acknowledge = (mutationId: string) => {
    if (mutationId === acknowledgedId) return;
    acknowledgedId = mutationId;
    void mutationClient.mutate(acknowledgeWriteRejectionMutation, {
      mutationId,
    });
  };

  const acknowledgeRefusal = () => {
    const current = feedback();
    if (current?.status === 'rejected') acknowledge(current.mutationId);
  };

  createSteadyEffect(
    () => {
      if (submittedId() !== null) return null;
      const current = feedback();
      return current?.status === 'rejected' ? current.mutationId : null;
    },
    (mutationId) => {
      if (mutationId !== null) acknowledge(mutationId);
    }
  );

  onCleanup(acknowledgeRefusal);

  const change = createMemo((): UsernameChange | null => {
    const current = feedback();
    const id = submittedId();
    if (id !== undefined && current?.mutationId !== id) return null;
    if (current?.status === 'confirmed' && id !== undefined)
      return { status: 'confirmed' };
    if (current?.status === 'pending') {
      return { status: 'pending', online: engine.status().online };
    }
    if (current?.status === 'rejected') {
      return { status: 'rejected', code: current.code ?? '' };
    }
    return null;
  });

  return { change, acknowledgeRefusal };
}
