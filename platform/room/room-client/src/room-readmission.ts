import { assert } from '@platform/assert-shared/singleton';
import type { Clock } from '@platform/clock-shared/types';
import type { ClientTransport } from '@platform/room-shared/transport';

const READMISSION_MIN_INTERVAL_MS = 5_000;

export function createReadmission(args: {
  readonly clock: Clock;
  readonly reconnect: (() => void) | undefined;
}) {
  let asking = false;
  let askedAt = Number.NEGATIVE_INFINITY;
  return {
    ask(): boolean {
      if (args.reconnect === undefined) return false;
      if (asking) return true;
      const now = args.clock.now();
      if (now - askedAt < READMISSION_MIN_INTERVAL_MS) return false;
      asking = true;
      askedAt = now;
      args.reconnect();
      return true;
    },
    admitted(): void {
      asking = false;
    },
  };
}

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
