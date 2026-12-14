import { claimUsernameMutation } from '@libs/profile-shared-ts/claim-username-mutation';
import { useSyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import { useMutationFeedback } from '@pkgs/sync-engine-client-ts/use-mutation-feedback';
import { type Accessor, createMemo } from 'solid-js';
import type { UsernameChange } from './username-change-feedback-view';

/** The profile shows outstanding changes. The editor tracks its own submission,
 * with undefined for the initial value and null for an unsaved draft. */
export function useUsernameChange(
  submittedId?: Accessor<string | null | undefined>
): Accessor<UsernameChange | null> {
  const feedback = useMutationFeedback(claimUsernameMutation.name);
  const engine = useSyncEngine();
  return createMemo((): UsernameChange | null => {
    const current = feedback();
    const id = submittedId?.();
    if (id !== undefined && (id === null || current?.mutationId !== id))
      return null;
    if (current?.status === 'confirmed' && id !== undefined)
      return { status: 'confirmed' };
    if (current?.status === 'pending') {
      return { status: 'pending', online: engine.status().online };
    }
    if (current?.status === 'rejected') {
      // A reopened editor contains the restored name, not the rejected draft.
      if (submittedId && id === undefined) return null;
      return { status: 'rejected', code: current.code ?? '' };
    }
    return null;
  });
}
