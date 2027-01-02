import { deferredComponent } from '@platform/async-client/deferred-component';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { Signal } from '@platform/ui-semantic-client/semantic-status';
import type { SpaceCloseRisk } from '@product/spaces-shared/space-close-policy';
import type { JSX } from '@solidjs/web';
import { createContext, createSignal, Show, useContext } from 'solid-js';
import { useLeaveSpace } from './use-leave-space';
import { useReadSpaceCloseRisk } from './use-space-close-risk';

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
  confirm?: boolean;
};

type PendingLeave = {
  readonly spaceId: string;
  readonly risk?: SpaceCloseRisk | undefined;
  readonly onSuccess?: (() => void) | undefined;
};

export type LeaveSpaceModals = {
  requestLeaveSpace: (
    spaceId: string,
    options?: RequestLeaveSpaceOptions
  ) => void;
};

const Ctx = createContext<LeaveSpaceModals | null>(null);

function InstantLeaveRunner(props: {
  readonly request: PendingLeave;
  readonly onDone: () => void;
  readonly onFailed: (request: PendingLeave) => void;
}): null {
  const leaveSpace = useLeaveSpace();
  createSteadyEffect(
    () => props.request,
    (request) => {
      void leaveSpace(request.spaceId).then(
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
 * Owns leave-space behavior at app scope: closes immediately without warning
 * when no progress will be lost, and prompts only when active play or unsaved
 * work is at risk.
 */
export function LeaveSpaceModalProvider(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const [pending, setPending] = createSignal<PendingLeave | null>(null);
  const [instant, setInstant] = createSignal<PendingLeave | null>(null);
  const readRisk = useReadSpaceCloseRisk();

  const requestLeaveSpace = (
    nextSpaceId: string,
    options?: RequestLeaveSpaceOptions
  ): void => {
    const onSuccess = options?.onSuccess;
    const risk = readRisk(nextSpaceId, { isHost: false });
    if (risk.safe && options?.confirm !== true) {
      setInstant(() =>
        onSuccess === undefined
          ? { spaceId: nextSpaceId }
          : { spaceId: nextSpaceId, onSuccess }
      );
      return;
    }
    setPending(() =>
      onSuccess === undefined
        ? { spaceId: nextSpaceId, risk }
        : { spaceId: nextSpaceId, risk, onSuccess }
    );
  };

  const modals: LeaveSpaceModals = { requestLeaveSpace };

  return (
    <Ctx value={modals}>
      {props.children}
      <Show when={instant()} keyed>
        {(request) => (
          <InstantLeaveRunner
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

export function useOptionalRequestLeaveSpace():
  | LeaveSpaceModals['requestLeaveSpace']
  | null {
  return useContext(Ctx)?.requestLeaveSpace ?? null;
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
