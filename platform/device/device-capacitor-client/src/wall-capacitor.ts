import './wall-capacitor-drawing-input';
import { App } from '@capacitor/app';
import {
  Capacitor,
  registerPlugin,
  SystemBars,
  SystemBarsStyle,
} from '@capacitor/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { type ConnectionStatus, Network } from '@capacitor/network';
import {
  buildHapticsPort,
  type HapticsPort,
} from '@platform/device-shared/haptics';
import {
  createInMemoryNetworkStatePort,
  networkStateNone,
} from '@platform/device-shared/network-state';
import { readWebNetworkState } from '@platform/device-shared/web-network-state';
import { createControllableLifecycle } from '@platform/sync-engine-shared/app-lifecycle';
import { answerAppFileReads } from './wall-capacitor-app-files';
import { createCapacitorStoreBilling } from './wall-capacitor-billing';
import { createCapacitorLaunchIcon } from './wall-capacitor-icon';
import {
  type AuthNavigationCoordinatorPorts,
  type AuthNavigationState,
  capacitorNavigation,
  createAuthNavigationCoordinator,
  createNativeShare,
  type NativeShare,
} from './wall-capacitor-navigation';
import { createCapacitorSqlClientPorts } from './wall-capacitor-sqlite';
import { nativeStorage } from './wall-capacitor-storage';

type SystemChromePlugin = {
  setBackgroundColor(options: {
    readonly color: string;
    readonly preference?: 'light' | 'dark' | 'system';
  }): Promise<void>;
  revealApp?(): Promise<void>;
};

const SystemChrome = registerPlugin<SystemChromePlugin>('SystemChrome');

function applySystemBars(
  scheme: 'light' | 'dark',
  background: string,
  preference?: 'light' | 'dark' | 'system'
): void {
  const style =
    scheme === 'light' ? SystemBarsStyle.Light : SystemBarsStyle.Dark;
  void SystemBars.setStyle({ style })
    .then(() =>
      SystemChrome.setBackgroundColor({
        color: background,
        ...(preference === undefined ? {} : { preference }),
      })
    )
    .catch(() => undefined);
}

export type CapacitorHapticsApi = Pick<
  typeof Haptics,
  | 'selectionStart'
  | 'selectionChanged'
  | 'selectionEnd'
  | 'impact'
  | 'notification'
>;

export type CapacitorHapticsController = {
  readonly port: HapticsPort;
  readonly setForeground: (isActive: boolean) => void;
};

export function createCapacitorHapticsController(
  api: CapacitorHapticsApi = Haptics
): CapacitorHapticsController {
  let selectionReady = false;
  let selectionChain = Promise.resolve();
  const impact = {
    light: ImpactStyle.Light,
    medium: ImpactStyle.Medium,
    heavy: ImpactStyle.Heavy,
  } as const;
  const notification = {
    success: NotificationType.Success,
    warning: NotificationType.Warning,
    error: NotificationType.Error,
  } as const;

  const setForeground = (isActive: boolean): void => {
    if (isActive && !selectionReady) {
      selectionReady = true;
      selectionChain = selectionChain
        .then(() => api.selectionStart())
        .catch(() => {
          selectionReady = false;
        });
      return;
    }
    if (!isActive && selectionReady) {
      selectionReady = false;
      selectionChain = selectionChain
        .then(() => api.selectionEnd())
        .catch(() => undefined);
    }
  };

  const port = buildHapticsPort((kind) => {
    if (kind === 'selection') {
      if (!selectionReady) {
        selectionReady = true;
        selectionChain = selectionChain
          .then(() => api.selectionStart())
          .then(() => api.selectionChanged())
          .catch(() => {
            selectionReady = false;
          });
        return;
      }
      selectionChain = selectionChain
        .then(() => api.selectionChanged())
        .catch(() => {
          selectionReady = false;
        });
      return;
    }
    if (kind === 'light' || kind === 'medium' || kind === 'heavy') {
      void api.impact({ style: impact[kind] }).catch(() => undefined);
      return;
    }
    void api.notification({ type: notification[kind] }).catch(() => undefined);
  });

  return { port, setForeground };
}

async function createCapacitorDevice(
  start: (send: typeof applySystemBars) => void
) {
  if (!Capacitor.isNativePlatform()) {
    throw new Error('A native runtime is required');
  }
  start(applySystemBars);
  answerAppFileReads(window);
  const status = createControllableLifecycle();
  const network = createInMemoryNetworkStatePort(networkStateNone());
  const haptics = createCapacitorHapticsController();
  let receivedNetwork = false;
  let receivedForeground = false;
  const setNetwork = (value: ConnectionStatus) => {
    receivedNetwork = true;
    network.emit(
      readWebNetworkState({
        onLine: value.connected,
        connection: { type: value.connectionType },
      })
    );
    status.setOnline(value.connected);
  };
  await Promise.all([
    Network.addListener('networkStatusChange', setNetwork),
    App.addListener('appStateChange', ({ isActive }) => {
      receivedForeground = true;
      status.setForeground(isActive);
      haptics.setForeground(isActive);
    }),
    Network.getStatus().then((value) => {
      if (!receivedNetwork) setNetwork(value);
    }),
    App.getState().then((value) => {
      if (!receivedForeground) {
        status.setForeground(value.isActive);
        haptics.setForeground(value.isActive);
      }
    }),
  ]);
  return {
    lifecycle: status.lifecycle,
    network,
    haptics: haptics.port,
  };
}

export type LinkPolicy = {
  readonly callbackUrl: string;
  readonly route: (
    href: string,
    options?: { readonly allowRecovery: boolean }
  ) => string | null;
};

export function createShareLink(policy: LinkPolicy, nativeShare?: NativeShare) {
  return createNativeShare((path) => {
    const url = new URL(path, policy.callbackUrl).href;
    if (policy.route(url) === null) throw new Error('Invalid shared route');
    return url;
  }, nativeShare);
}

export function createAuthNavigationHandlers(
  policy: LinkPolicy,
  state: AuthNavigationState,
  options?: AuthNavigationCoordinatorPorts
) {
  const { finish, onBrowserFinished, ports } = createAuthNavigationCoordinator(
    state,
    options
  );
  const onLink = ({ url }: { url: string }) => {
    const route = policy.route(url, { allowRecovery: true });
    if (route === null) return;
    state.received = true;
    const parsed = new URL(url);
    if (
      state.pending &&
      parsed.origin + parsed.pathname === policy.callbackUrl
    ) {
      finish({ type: 'success', url });
      void ports.closeBrowser?.().catch(() => undefined);
    } else {
      ports.presentRoute(route);
    }
  };

  return { finish, onBrowserFinished, onLink };
}

export async function createCapacitorPlatform(
  policy: LinkPolicy,
  start: (send: typeof applySystemBars) => void
) {
  const state: AuthNavigationState = { pending: undefined, received: false };
  const [device, navigation] = await Promise.all([
    createCapacitorDevice(start),
    capacitorNavigation(
      policy,
      state,
      createAuthNavigationHandlers(policy, state)
    ),
  ]);
  const storeBilling = createCapacitorStoreBilling();
  const launchIcon = createCapacitorLaunchIcon();
  const sqlPorts = createCapacitorSqlClientPorts();
  const revealApp = (): void => {
    void SystemChrome.revealApp?.().catch(() => undefined);
  };
  return {
    ...device,
    ...navigation,
    shareLink: createShareLink(policy),
    revealApp,
    secureStorage: nativeStorage(),
    ...(storeBilling !== undefined ? { storeBilling } : {}),
    ...(launchIcon !== undefined ? { launchIcon } : {}),
    ...(sqlPorts !== undefined
      ? {
          createSqlClient: sqlPorts.createSqlClient,
          resetLocalSql: sqlPorts.resetLocalSql,
        }
      : {}),
  };
}
