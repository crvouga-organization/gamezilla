import { deferredComponent } from '@platform/async-client/deferred-component';
import { Signal } from '@platform/ui-semantic-client/semantic-status';
import type { JSX } from '@solidjs/web';
import { createContext, createSignal, Show, useContext } from 'solid-js';
import { useOptionalSpaceOpenRooms } from './space-open-rooms-store';

const ConnectedStopSpaceConfirmModal = deferredComponent(
  () => import('./stop-space-confirm-modal'),
  'ConnectedStopSpaceConfirmModal',
  { fallback: () => <Signal event="opening" />, whenMissing: 'say-so' }
);

export function prefetchStopSpaceConfirmModal(): Promise<unknown> {
  return ConnectedStopSpaceConfirmModal.preload();
}

export type RequestStopSpaceOptions = {
  onSuccess?: () => void;
};

type PendingStop = {
  spaceId: string;
  onSuccess?: (() => void) | undefined;
};

export type StopSpaceModals = {
  requestStopSpace: (
    spaceId: string,
    options?: RequestStopSpaceOptions
  ) => void;
};

const Ctx = createContext<StopSpaceModals | null>(null);

/**
 * Owns the end-space confirm modal at app scope so it stays mounted through
 * loading → success even when the space drops out of the user's active list.
 */
export function StopSpaceModalProvider(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const [pending, setPending] = createSignal<PendingStop | null>(null);
  const rooms = useOptionalSpaceOpenRooms();

  const requestStopSpace = (
    spaceId: string,
    options?: RequestStopSpaceOptions
  ): void => {
    rooms?.getEntry(spaceId)?.room.sendWaiting();
    const onSuccess = options?.onSuccess;
    setPending(() =>
      onSuccess === undefined ? { spaceId } : { spaceId, onSuccess }
    );
  };

  const modals: StopSpaceModals = { requestStopSpace };

  return (
    <Ctx value={modals}>
      {props.children}
      <Show when={pending()}>
        {(request) => (
          <ConnectedStopSpaceConfirmModal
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

export function useRequestStopSpace(): StopSpaceModals['requestStopSpace'] {
  const v = useContext(Ctx);
  if (v === null) {
    throw new Error(
      'useRequestStopSpace: StopSpaceModalProvider missing — wrap with AppProviders'
    );
  }
  return v.requestStopSpace;
}
