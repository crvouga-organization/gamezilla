import type { ActorHost } from '@platform/actor-shared/actor';

export function prioritizeSimulation(
  host: ActorHost,
  hold: () => () => void
): ActorHost {
  return (name) => {
    const port = host(name);
    if (!port || !name.endsWith('-simulation')) return port;
    const release = hold();
    return {
      ...port,
      close() {
        try {
          port.close();
        } finally {
          release();
        }
      },
    };
  };
}
