import { useLocalDbReady } from '@libs/app-env-client-ts/local-db-ready-context';
import { useMyId } from '@libs/auth-client-ts/use-current-user';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { deferredComponent } from '@pkgs/async-root-client-ts/deferred-component';
import { asKeyword } from '@pkgs/keyword-shared-ts/keyword';
import { createKvState } from '@pkgs/kv-root-client-ts/solid';
import { jsonKvCodec } from '@pkgs/kv-root-shared-ts/kv-state-codec';
import type { Decision } from '@pkgs/permissions-shared-ts/decision';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createContext,
  createMemo,
  createSignal,
  Show,
  untrack,
  useContext,
} from 'solid-js';

type Dismissed = { readonly accountId: string };

const NONE: Dismissed = { accountId: '' };

const DISMISSED_KEY = asKeyword('spaces.hosting-invite/dismissed');
const DISMISSED_VALUE_ATTR = asKeyword('spaces.hosting-invite/value');

function isDismissed(value: unknown): value is Dismissed {
  return (
    typeof value === 'object' &&
    value !== null &&
    'accountId' in value &&
    typeof value.accountId === 'string'
  );
}

const DISMISSED_CODEC = jsonKvCodec<Dismissed>(
  DISMISSED_VALUE_ATTR,
  isDismissed
);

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

function useDismissedHostingInvite() {
  const myId = useMyId();
  const [hydrated, setHydrated] = createSignal(false);
  const [dismissed, setDismissed] = createKvState<Dismissed>({
    key: DISMISSED_KEY,
    default: NONE,
    codec: DISMISSED_CODEC,
    onHydrated: () => setHydrated(true),
  });
  const isDismissedForMe = createMemo(() => {
    const id = myId();
    return id.length > 0 && dismissed().accountId === id;
  });
  return {
    readyToShowPassive: (): boolean => hydrated() && !isDismissedForMe(),
    markDismissed: (): void => {
      const id = untrack(myId);
      if (id.length > 0) setDismissed({ accountId: id });
    },
    reset: (): void => setDismissed(NONE),
  };
}

/** Hosting count, the Plus invitation, and ending a second space another device made. */
export function HostingAccount(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const dbReady = useLocalDbReady();
  const persistence = useDismissedHostingInvite();
  const [decision, setDecision] = createSignal<Decision | null>(null);
  const [showing, setShowing] = createSignal(false);
  const [offered, setOffered] = createSignal(false);
  let standing = false;
  const offer = (next: Decision): void => {
    standing = true;
    setDecision(next);
    setOffered(true);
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
    setOffered(false);
    setShowing(false);
    persistence.reset();
  };
  const dismiss = (): void => {
    setShowing(false);
    setOffered(false);
    persistence.markDismissed();
  };
  const modalVisible = (): boolean =>
    showing() && (offered() || persistence.readyToShowPassive());
  const api: HostingInviteApi = { decision, offer, note, clear };

  return (
    <HostingInviteContext value={api}>
      <Show when={dbReady()}>
        <HostingCollapse note={note} />
      </Show>
      <Show when={decision()}>
        {(shown) => (
          <DenialModal
            decision={shown()}
            visible={modalVisible()}
            onDismiss={dismiss}
            testId={Handles.spacesHostingLimit}
          />
        )}
      </Show>
      {props.children}
    </HostingInviteContext>
  );
}
