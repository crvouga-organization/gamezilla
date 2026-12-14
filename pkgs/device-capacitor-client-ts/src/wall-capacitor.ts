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
  createInMemoryNetworkStatePort,
  networkStateNone,
} from '@pkgs/device-shared-ts/network-state';
import { readWebNetworkState } from '@pkgs/device-shared-ts/web-network-state';
import { createControllableLifecycle } from '@pkgs/sync-engine-shared-ts/app-lifecycle';
import { createCapacitorStoreBilling } from './wall-capacitor-billing';
import {
  capacitorNavigation,
  type LinkPolicy,
} from './wall-capacitor-navigation';
import { createCapacitorSqlClientFactory } from './wall-capacitor-sqlite';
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

function createCapacitorHaptics() {
  return {
    selection: () => {
      void Haptics.selectionChanged().catch(() => undefined);
    },
    impact: () => {
      void Haptics.impact({ style: ImpactStyle.Light }).catch(() => undefined);
    },
    warning: () => {
      void Haptics.notification({ type: NotificationType.Warning }).catch(
        () => undefined
      );
    },
    success: () => {
      void Haptics.notification({ type: NotificationType.Success }).catch(
        () => undefined
      );
    },
    error: () => {
      void Haptics.notification({ type: NotificationType.Error }).catch(
        () => undefined
      );
    },
  };
}

async function createCapacitorDevice(
  start: (send: typeof applySystemBars) => void
) {
  if (!Capacitor.isNativePlatform()) {
    throw new Error('A native runtime is required');
  }
  start(applySystemBars);
  const status = createControllableLifecycle();
  const network = createInMemoryNetworkStatePort(networkStateNone());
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
    }),
    Network.getStatus().then((value) => {
      if (!receivedNetwork) setNetwork(value);
    }),
    App.getState().then((value) => {
      if (!receivedForeground) status.setForeground(value.isActive);
    }),
  ]);
  return {
    lifecycle: status.lifecycle,
    network,
    haptics: createCapacitorHaptics(),
  };
}

export async function createCapacitorPlatform(
  policy: LinkPolicy,
  start: (send: typeof applySystemBars) => void
) {
  const [device, navigation] = await Promise.all([
    createCapacitorDevice(start),
    capacitorNavigation(policy),
  ]);
  const storeBilling = createCapacitorStoreBilling();
  const createSqlClient = createCapacitorSqlClientFactory();
  const revealApp = (): void => {
    if (Capacitor.getPlatform() === 'ios') {
      void SystemChrome.revealApp?.().catch(() => undefined);
    }
  };
  return {
    ...device,
    ...navigation,
    revealApp,
    secureStorage: nativeStorage(),
    ...(storeBilling !== undefined ? { storeBilling } : {}),
    ...(createSqlClient !== undefined ? { createSqlClient } : {}),
  };
}
