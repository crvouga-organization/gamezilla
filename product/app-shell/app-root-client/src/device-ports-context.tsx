import type { NetworkStatePort } from '@platform/device-shared/network-state';
import { defineContext } from '@platform/solid-context-client/define-context';
import type { DevMenuPort } from '@product/app-root-shared/ports';
import type { JSX } from '@solidjs/web';
import { untrack } from 'solid-js';

const NetworkStateContext = defineContext<NetworkStatePort>('NetworkState');
const DevMenuContext = defineContext<DevMenuPort>('DevMenu');

export function DevicePortsProvider(props: {
  readonly network: NetworkStatePort;
  readonly devMenu: DevMenuPort;
  readonly children: JSX.Element;
}): JSX.Element {
  const network = untrack(() => props.network);
  const devMenu = untrack(() => props.devMenu);
  return (
    <NetworkStateContext.Provider value={network}>
      <DevMenuContext.Provider value={devMenu}>
        {props.children}
      </DevMenuContext.Provider>
    </NetworkStateContext.Provider>
  );
}

export function useNetworkStatePort(): NetworkStatePort {
  return NetworkStateContext.use();
}
