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
import {
  capacitorNavigation,
  type LinkPolicy,
} from './wall-capacitor-navigation';
import { createCapacitorSqlClientPorts } from './wall-capacitor-sqlite';
import { nativeStorage } from './wall-capacitor-storage';
import { createNativeRewards } from './wall-rewards';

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

function createCapacitorHaptics(): HapticsPort {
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
  return buildHapticsPort((kind) => {
    if (kind === 'selection') {
      selectionChain = selectionChain
        .then(() => Haptics.selectionStart())
        .then(() => Haptics.selectionChanged())
        .then(() => Haptics.selectionEnd())
        .catch(() => undefined);
      return;
    }
    if (kind === 'light' || kind === 'medium' || kind === 'heavy') {
      void Haptics.impact({ style: impact[kind] }).catch(() => undefined);
      return;
    }
    void Haptics.notification({ type: notification[kind] }).catch(
      () => undefined
    );
  });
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
  const sqlPorts = createCapacitorSqlClientPorts();
  const revealApp = (): void => {
    if (Capacitor.getPlatform() === 'ios') {
      void SystemChrome.revealApp?.().catch(() => undefined);
    }
  };
  return {
    ...device,
    ...navigation,
    nativeRewards,
    revealApp,
    secureStorage: nativeStorage(),
    ...(storeBilling !== undefined ? { storeBilling } : {}),
    ...(sqlPorts !== undefined
      ? {
          createSqlClient: sqlPorts.createSqlClient,
          resetLocalSql: sqlPorts.resetLocalSql,
        }
      : {}),
  };
}

function nativeRewards(
  setPrivacy: Parameters<typeof createNativeRewards>[0],
  registerRefresh?: Parameters<typeof createNativeRewards>[2]
) {
  if (!Capacitor.isPluginAvailable('AdMob')) {
    registerRefresh?.(undefined);
    return undefined;
  }
  return createNativeRewards(
    setPrivacy,
    Capacitor.getPlatform(),
    registerRefresh
  );
}
