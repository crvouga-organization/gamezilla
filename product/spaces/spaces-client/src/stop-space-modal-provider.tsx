import { deferredComponent } from '@platform/async-client/deferred-component';
import { Signal } from '@platform/ui-semantic-client/semantic-status';
import type { JSX } from '@solidjs/web';
import { createContext, createSignal, Show, useContext } from 'solid-js';
import type { SpaceCloseRequest } from './space-close-runners';
import { useOptionalSpaceOpenRooms } from './space-open-rooms-store';

const ConnectedStopSpaceConfirmModal = deferredComponent(
  () => import('./stop-space-confirm-modal'),
  'ConnectedStopSpaceConfirmModal',
  { fallback: () => <Signal event="opening" />, whenMissing: 'say-so' }
);

const StopSpaceRequestRunner = deferredComponent(
  () => import('./space-close-runners'),
  'StopSpaceRequestRunner',
  { fallback: () => null }
);

export function prefetchStopSpaceConfirmModal(): Promise<unknown> {
  return Promise.all([
    ConnectedStopSpaceConfirmModal.preload(),
    StopSpaceRequestRunner.preload(),
  ]);
}

export type RequestStopSpaceOptions = {
  onSuccess?: () => void;
  confirm?: boolean;
};

export type StopSpaceModals = {
  requestStopSpace: (
    spaceId: string,
    options?: RequestStopSpaceOptions
  ) => void;
};

const Ctx = createContext<StopSpaceModals | null>(null);

/**
 * Owns space closing for hosts at app scope: closes immediately without any
 * prompt when nothing will be lost and no other users are using the space,
 * and confirms only when closing would kick other people or lose unsaved work.
 */
export function StopSpaceModalProvider(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const [pending, setPending] = createSignal<SpaceCloseRequest | null>(null);
  const [checking, setChecking] = createSignal<SpaceCloseRequest | null>(null);
  const rooms = useOptionalSpaceOpenRooms();

  const requestStopSpace = (
    spaceId: string,
    options?: RequestStopSpaceOptions
  ): void => {
    rooms?.getEntry(spaceId)?.room.sendWaiting();
    const onSuccess = options?.onSuccess;
    const confirm = options?.confirm === true;
    setChecking(() =>
      onSuccess === undefined
        ? { spaceId, confirm }
        : { spaceId, confirm, onSuccess }
    );
  };

  const modals: StopSpaceModals = { requestStopSpace };

  return (
    <Ctx value={modals}>
      {props.children}
      <Show when={checking()} keyed>
        {(request) => (
          <StopSpaceRequestRunner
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
          <ConnectedStopSpaceConfirmModal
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

export function useRequestStopSpace(): StopSpaceModals['requestStopSpace'] {
  const v = useContext(Ctx);
  if (v === null) {
    throw new Error(
      'useRequestStopSpace: StopSpaceModalProvider missing — wrap with AppProviders'
    );
  }
  return v.requestStopSpace;
}
