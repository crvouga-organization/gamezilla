// @io-wall-ok coordination
import type { TabChannels } from '@pkgs/browser-root-shared-ts/tab-channels';
import { maybeMissing } from './maybe-missing';

function withData<T>(
  hear: (data: T) => void
): (event: MessageEvent<T>) => void {
  return ({ data }) => hear(data);
}

export function webTabChannels(): TabChannels | null {
  const Channel = maybeMissing(globalThis.BroadcastChannel);
  if (Channel === undefined) return null;
  return {
    open: (name) => {
      const channel = new Channel(name);
      return {
        post: (data) => channel.postMessage(data),
        listen: (hear) => {
          channel.onmessage = withData(hear);
        },
        close: () => channel.close(),
      };
    },
  };
}
