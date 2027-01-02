import { deferredComponent } from '@platform/async-client/deferred-component';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { Signal } from '@platform/ui-semantic-client/semantic-status';
import type { SpaceCloseRisk } from '@product/spaces-shared/space-close-policy';
import type { JSX } from '@solidjs/web';
import { createContext, createSignal, Show, useContext } from 'solid-js';
import { useOptionalSpaceOpenRooms } from './space-open-rooms-store';
import { useReadSpaceCloseRisk } from './use-space-close-risk';
import { useStopSpace } from './use-stop-space';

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
  confirm?: boolean;
};

type PendingStop = {
  readonly spaceId: string;
  readonly risk?: SpaceCloseRisk | undefined;
  readonly onSuccess?: (() => void) | undefined;
};

export type StopSpaceModals = {
  requestStopSpace: (
    spaceId: string,
    options?: RequestStopSpaceOptions
  ) => void;
};

const Ctx = createContext<StopSpaceModals | null>(null);

function InstantStopRunner(props: {
  readonly request: PendingStop;
  readonly onDone: () => void;
  readonly onFailed: (request: PendingStop) => void;
}): null {
  const stopSpace = useStopSpace();
  createSteadyEffect(
    () => props.request,
    (request) => {
      void stopSpace(request.spaceId).then(
        () => {
          request.onSuccess?.();
          props.onDone();
        },
        () => {
          props.onFailed(request);
        }
      );
    }
  );
  return null;
}

/**
 * Owns space closing for hosts at app scope: closes immediately without any
 * prompt when nothing will be lost and no other users are using the space,
 * and confirms only when closing would kick other people or lose unsaved work.
 */
export function StopSpaceModalProvider(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const [pending, setPending] = createSignal<PendingStop | null>(null);
  const [instant, setInstant] = createSignal<PendingStop | null>(null);
  const rooms = useOptionalSpaceOpenRooms();
  const readRisk = useReadSpaceCloseRisk();

  const requestStopSpace = (
    spaceId: string,
    options?: RequestStopSpaceOptions
  ): void => {
    rooms?.getEntry(spaceId)?.room.sendWaiting();
    const onSuccess = options?.onSuccess;
    const risk = readRisk(spaceId, { isHost: true });
    if (risk.safe && options?.confirm !== true) {
      setInstant(() =>
        onSuccess === undefined ? { spaceId } : { spaceId, onSuccess }
      );
      return;
    }
    setPending(() =>
      onSuccess === undefined ? { spaceId, risk } : { spaceId, risk, onSuccess }
    );
  };

  const modals: StopSpaceModals = { requestStopSpace };

  return (
    <Ctx value={modals}>
      {props.children}
      <Show when={instant()} keyed>
        {(request) => (
          <InstantStopRunner
            request={request}
            onDone={() => setInstant((cur) => (cur === request ? null : cur))}
            onFailed={(failed) => {
              setInstant((cur) => (cur === failed ? null : cur));
              setPending(() => failed);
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

export function useOptionalRequestStopSpace():
  | StopSpaceModals['requestStopSpace']
  | null {
  return useContext(Ctx)?.requestStopSpace ?? null;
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
