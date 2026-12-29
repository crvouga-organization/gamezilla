import { assert } from '@platform/assert-shared/singleton';
import type { ClientTransport } from '@platform/room-shared/transport';

export type TransportHandover = {
  readonly leave: (previous: ClientTransport) => void;
  readonly arrived: () => void;
};

export function createTransportHandover(): TransportHandover {
  let leaving: ClientTransport | null = null;
  const arrived = (): void => {
    const previous = leaving;
    leaving = null;
    previous?.destroy();
  };
  return {
    leave: (previous) => {
      assert.defined(previous, 'a handover needs the connection that leaves');
      if (!previous.isConnected) {
        previous.destroy();
        return;
      }
      arrived();
      leaving = previous;
      previous.onHandlers({
        onClose: () => {
          if (leaving === previous) arrived();
        },
      });
    },
    arrived,
  };
}
