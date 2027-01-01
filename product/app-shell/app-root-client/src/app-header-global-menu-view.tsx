import { usePreferenceTasks } from '@platform/design-system-client/design-system-commands';
import { useLingui } from '@platform/lingui-solid-client/macro';
import {
  type Option,
  Options,
} from '@platform/ui-semantic-client/semantic-collection';
import {
  Portrait,
  type PortraitPurpose,
} from '@platform/ui-semantic-client/semantic-identity';
import type { Availability } from '@platform/ui-semantic-client/semantic-status';
import type { GlobalMenuIdentity } from '@product/app-env-client/global-menu-identity-context';
import { useAccessContent } from '@product/permissions-client/access-content';
import { Handles } from '@product/test-ids-shared/handles';

import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo, createSignal, untrack } from 'solid-js';

import { useConnectivityStatusLabel } from './connection-copy';

export type AppHeaderGlobalMenuViewProps = {
  /** Who is signed in on this device, as the identity publisher shows it. */
  readonly identity: GlobalMenuIdentity;
  /** The connection in one dot: online, offline, syncing or a sync issue. */
  readonly connectivity: Availability;
  /** Open the row's screen. */
  readonly onNavigate: (href: string) => void;
  readonly canViewBilling?: boolean | undefined;
  readonly defaultOpen?: boolean | undefined;
};

export function connectivityMenuAction(row: {
  readonly label: string;
  readonly status: Availability;
  readonly statusLabel: string;
  readonly onClick: () => void;
}): Option {
  return {
    task: 'connectivity',
    label: row.label,
    description: row.statusLabel,
    status: row.status,
    run: row.onClick,
  };
}

function hasUsernameWithoutAccountAddress(
  identity: GlobalMenuIdentity
): boolean {
  const { usernameLabel, email } = identity;
  return (
    usernameLabel !== null &&
    usernameLabel.length > 0 &&
    (email === null || email.length === 0)
  );
}

function useAccountAction(
  props: AppHeaderGlobalMenuViewProps
): Accessor<Option> {
  const { t } = useLingui();
  return createMemo(() => {
    const signedOut = hasUsernameWithoutAccountAddress(props.identity);
    return {
      task: signedOut ? 'sign-in' : 'account',
      label: signedOut ? t`Sign in` : t`Account`,
      run: () => props.onNavigate('/more/account'),
      dataSet: { testid: Handles.globalMenuAccount },
    };
  });
}

function shortcutsForOpening(props: AppHeaderGlobalMenuViewProps) {
  return {
    billing: props.canViewBilling === true,
    connection:
      props.connectivity === 'offline' || props.connectivity === 'warning',
  };
}

function useGlobalMenuActions(
  props: AppHeaderGlobalMenuViewProps,
  offered: Accessor<ReturnType<typeof shortcutsForOpening>>
): Accessor<readonly Option[]> {
  const { t } = useLingui();
  const connectivityStatusLabel = useConnectivityStatusLabel();
  const copy = useAccessContent();
  const preferences = usePreferenceTasks();
  const account = useAccountAction(props);
  const go = (href: string) => () => props.onNavigate(href);
  return createMemo(() => [
    account(),
    {
      task: 'settings',
      label: t`Settings`,
      run: go('/more'),
      dataSet: { testid: Handles.globalMenuSettings },
    },
    ...(offered().billing
      ? [
          {
            task: 'billing' as const,
            label: copy.name,
            run: go('/more/billing'),
            dataSet: { testid: Handles.globalMenuOffer },
          },
        ]
      : []),
    {
      task: 'usage',
      label: t`Usage`,
      run: go('/more/usage'),
    },
    ...preferences().filter(({ task }) => task === 'mute' || task === 'unmute'),
    ...(offered().connection
      ? [
          connectivityMenuAction({
            label: t`Connection status`,
            status: props.connectivity,
            statusLabel: connectivityStatusLabel(props.connectivity),
            onClick: go('/more/troubleshooting'),
          }),
        ]
      : []),
  ]);
}

function accountFace(
  identity: GlobalMenuIdentity,
  purpose: PortraitPurpose
): JSX.Element {
  const render = identity.avatar;
  if (render === null) return <Portrait subject="self" purpose={purpose} />;
  return render(purpose);
}

function useGlobalMenuHeader(props: AppHeaderGlobalMenuViewProps): Accessor<{
  title: string;
  description?: string | undefined;
  portrait: JSX.Element;
}> {
  const { t } = useLingui();
  return createMemo(() => {
    const current = props.identity;
    const { usernameLabel, email } = current;
    const portrait = accountFace(current, 'owner');
    if (hasUsernameWithoutAccountAddress(current)) {
      return {
        title: usernameLabel ?? '',
        description: t`Guest on this device`,
        portrait,
      };
    }
    if (usernameLabel !== null && usernameLabel.length > 0) {
      return {
        title: usernameLabel,
        description: email ?? undefined,
        portrait,
      };
    }
    if (email !== null && email.length > 0) {
      return { title: email, portrait };
    }
    return { title: t`Account`, portrait };
  });
}

/**
 * Keep mute within reach during play. Choose optional shortcuts on opening
 * so live updates can change a label without moving the focused row.
 */
export function AppHeaderGlobalMenuView(
  props: AppHeaderGlobalMenuViewProps
): JSX.Element {
  const { t } = useLingui();
  const [offered, setOffered] = createSignal(
    untrack(() => shortcutsForOpening(props))
  );
  const actions = useGlobalMenuActions(props, offered);
  const header = useGlobalMenuHeader(props);
  const face = createMemo(() => accountFace(props.identity, 'account'));
  return (
    <Options
      scope="account"
      actions={actions()}
      account={{ ...header(), identity: face() }}
      name={t`Account menu`}
      defaultOpen={props.defaultOpen}
      onOpen={() => setOffered(shortcutsForOpening(props))}
      dataSet={{ testid: Handles.statusCurrentUser }}
    />
  );
}
