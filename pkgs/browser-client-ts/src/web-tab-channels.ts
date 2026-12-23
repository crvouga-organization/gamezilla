// @io-wall-ok coordination
import type { TabChannels } from '@pkgs/browser-root-shared-ts/tab-channels';

export function webTabChannels(): TabChannels | null {
  if (typeof BroadcastChannel === 'undefined') return null;
  return {
    open: (name) => {
      const channel = new BroadcastChannel(name);
      return {
        post: (data) => channel.postMessage(data),
        listen: (hear) => {
          channel.onmessage = ({ data }) => hear(data);
        },
        close: () => channel.close(),
      };
    },
  };
}
