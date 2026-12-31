import { deferredComponent } from '@platform/async-client/deferred-component';
import { Signal } from '@platform/ui-semantic-client/semantic-status';
import type { JSX } from '@solidjs/web';
import { createContext, createSignal, Show, useContext } from 'solid-js';

const ConnectedLeaveSpaceConfirmModal = deferredComponent(
  () => import('./leave-space-confirm-modal'),
  'ConnectedLeaveSpaceConfirmModal',
  { fallback: () => <Signal event="opening" />, whenMissing: 'say-so' }
);

export function prefetchLeaveSpaceConfirmModal(): Promise<unknown> {
  return ConnectedLeaveSpaceConfirmModal.preload();
}

export type RequestLeaveSpaceOptions = {
  onSuccess?: () => void;
};

type PendingLeave = {
  spaceId: string;
  onSuccess?: (() => void) | undefined;
};

export type LeaveSpaceModals = {
  requestLeaveSpace: (
    spaceId: string,
    options?: RequestLeaveSpaceOptions
  ) => void;
};

const Ctx = createContext<LeaveSpaceModals | null>(null);

/**
 * Owns leave-space confirm modals at app scope so they stay mounted through
 * loading → success even when the space drops out of the user's active list.
 * Host leave stops the space (I4) — confirm copy matches End when still host.
 */
export function LeaveSpaceModalProvider(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const [pending, setPending] = createSignal<PendingLeave | null>(null);

  const requestLeaveSpace = (
    nextSpaceId: string,
    options?: RequestLeaveSpaceOptions
  ): void => {
    const onSuccess = options?.onSuccess;
    setPending(() =>
      onSuccess === undefined
        ? { spaceId: nextSpaceId }
        : { spaceId: nextSpaceId, onSuccess }
    );
  };

  const modals: LeaveSpaceModals = { requestLeaveSpace };

  return (
    <Ctx value={modals}>
      {props.children}
      <Show when={pending()}>
        {(request) => (
          <ConnectedLeaveSpaceConfirmModal
            spaceId={request().spaceId}
            visible={pending() !== null}
            onClose={() => setPending(() => null)}
            onSuccess={() => pending()?.onSuccess?.()}
          />
        )}
      </Show>
    </Ctx>
  );
}

export function useRequestLeaveSpace(): LeaveSpaceModals['requestLeaveSpace'] {
  const v = useContext(Ctx);
  if (v === null) {
    throw new Error(
      'useRequestLeaveSpace: LeaveSpaceModalProvider missing — wrap with AppProviders'
    );
  }
  return v.requestLeaveSpace;
}
