import { deferredComponent } from '@platform/async-client/deferred-component';
import { Signal } from '@platform/ui-semantic-client/semantic-status';
import type { JSX } from '@solidjs/web';
import { createContext, createSignal, Show, useContext } from 'solid-js';
import type { SpaceCloseRequest } from './space-close-runners';

const ConnectedLeaveSpaceConfirmModal = deferredComponent(
  () => import('./leave-space-confirm-modal'),
  'ConnectedLeaveSpaceConfirmModal',
  { fallback: () => <Signal event="opening" />, whenMissing: 'say-so' }
);

const LeaveSpaceRequestRunner = deferredComponent(
  () => import('./space-close-runners'),
  'LeaveSpaceRequestRunner',
  { fallback: () => null }
);

export function prefetchLeaveSpaceConfirmModal(): Promise<unknown> {
  return Promise.all([
    ConnectedLeaveSpaceConfirmModal.preload(),
    LeaveSpaceRequestRunner.preload(),
  ]);
}

export type RequestLeaveSpaceOptions = {
  onSuccess?: () => void;
  confirm?: boolean;
};

export type LeaveSpaceModals = {
  requestLeaveSpace: (
    spaceId: string,
    options?: RequestLeaveSpaceOptions
  ) => void;
};

const Ctx = createContext<LeaveSpaceModals | null>(null);

/**
 * Owns leave-space behavior at app scope: closes immediately without warning
 * when no progress will be lost, and prompts only when active play or unsaved
 * work is at risk.
 */
export function LeaveSpaceModalProvider(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const [pending, setPending] = createSignal<SpaceCloseRequest | null>(null);
  const [checking, setChecking] = createSignal<SpaceCloseRequest | null>(null);

  const requestLeaveSpace = (
    nextSpaceId: string,
    options?: RequestLeaveSpaceOptions
  ): void => {
    const onSuccess = options?.onSuccess;
    const confirm = options?.confirm === true;
    setChecking(() =>
      onSuccess === undefined
        ? { spaceId: nextSpaceId, confirm }
        : { spaceId: nextSpaceId, confirm, onSuccess }
    );
  };

  const modals: LeaveSpaceModals = { requestLeaveSpace };

  return (
    <Ctx value={modals}>
      {props.children}
      <Show when={checking()} keyed>
        {(request) => (
          <LeaveSpaceRequestRunner
            request={request}
            onDone={() => setChecking((cur) => (cur === request ? null : cur))}
            onConfirm={(confirmed) => {
              setChecking((cur) => (cur === request ? null : cur));
              setPending(() => confirmed);
            }}
          />
        )}
      </Show>
      <Show when={pending()}>
        {(request) => (
          <ConnectedLeaveSpaceConfirmModal
            spaceId={request().spaceId}
            visible={pending() !== null}
            risk={request().risk}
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
