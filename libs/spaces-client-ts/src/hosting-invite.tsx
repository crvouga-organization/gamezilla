import { Handles } from '@libs/test-ids-shared-ts/handles';
import { deferredComponent } from '@pkgs/async-root-client-ts/deferred-component';
import type { Decision } from '@pkgs/permissions-shared-ts/decision';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createContext,
  createSignal,
  Show,
  useContext,
} from 'solid-js';

const DenialModal = deferredComponent(
  () => import('@libs/permissions-client-ts/denial-modal'),
  'DenialModal',
  { fallback: () => null }
);

const HostingCollapse = deferredComponent(
  () => import('./hosting-collapse'),
  'HostingCollapse',
  { fallback: () => null }
);

export function prefetchHostingInviteModal(): Promise<unknown> {
  return DenialModal.preload();
}

type HostingInviteApi = {
  readonly decision: Accessor<Decision | null>;
  readonly offer: (decision: Decision) => void;
  readonly note: (decision: Decision) => void;
  readonly clear: () => void;
};

const HostingInviteContext = createContext<HostingInviteApi | null>(null);

export function useHostingInvite(): HostingInviteApi {
  const ctx = useContext(HostingInviteContext);
  if (ctx !== null) return ctx;
  return {
    decision: () => null,
    offer: () => undefined,
    note: () => undefined,
    clear: () => undefined,
  };
}

/** Hosting count, the Plus invitation, and ending a second space another device made. */
export function HostingAccount(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const [decision, setDecision] = createSignal<Decision | null>(null);
  const [showing, setShowing] = createSignal(false);
  let standing = false;
  const offer = (next: Decision): void => {
    standing = true;
    setDecision(next);
    setShowing(true);
  };
  const note = (next: Decision): void => {
    if (!standing) setShowing(true);
    standing = true;
    setDecision(next);
  };
  const clear = (): void => {
    standing = false;
    setDecision(null);
    setShowing(false);
  };
  const api: HostingInviteApi = { decision, offer, note, clear };

  return (
    <HostingInviteContext value={api}>
      <HostingCollapse note={note} />
      <Show when={decision()}>
        {(shown) => (
          <DenialModal
            decision={shown()}
            visible={showing()}
            onDismiss={() => setShowing(false)}
            testId={Handles.spacesHostingLimit}
          />
        )}
      </Show>
      {props.children}
    </HostingInviteContext>
  );
}
