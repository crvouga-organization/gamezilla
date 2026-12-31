import { deferredComponent } from '@platform/async-client/deferred-component';
import { asKeyword } from '@platform/keyword-shared/keyword';
import { createKvState } from '@platform/kv-client/solid';
import { jsonKvCodec } from '@platform/kv-shared/kv-state-codec';
import type { Decision } from '@platform/policy-shared/decision';
import { Signal } from '@platform/ui-semantic-client/semantic-status';
import { useLocalDbReady } from '@product/app-env-client/local-db-ready-context';
import {
  type HostingInvite,
  HostingInviteSlot,
} from '@product/app-module-client/hosting-invite-slot';
import { useMyId } from '@product/auth-client/use-current-user';
import { OpeningHandles as Handles } from '@product/test-ids-shared/opening-handles';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, Show, untrack } from 'solid-js';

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
  () => import('@product/permissions-client/denial-modal'),
  'DenialModal',
  { fallback: () => <Signal event="opening" />, whenMissing: 'say-so' }
);

const HostedSpacesProbe = deferredComponent(
  () => import('./hosted-spaces-probe'),
  'HostedSpacesProbe',
  { fallback: () => null }
);

export function prefetchHostingInviteModal(): Promise<unknown> {
  return DenialModal.preload();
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

/** Show a configured hosting limit only when a start was refused. */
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
  const invite: HostingInvite = { decision, offer, note, clear };

  return (
    <HostingInviteSlot value={invite}>
      <Show when={dbReady()}>
        <HostedSpacesProbe />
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
    </HostingInviteSlot>
  );
}
