// @io-wall-ok coordination
import type {
  ActorEntry,
  ActorHost,
  ActorPort,
} from '@platform/async-shared/actor';
import type { Timers } from '@platform/clock-shared/types';
import { hasWorkers, startWorker } from './web-tab-workers';

const STARTUP_TIMEOUT_MS = 15_000;

// MessagePort queues asks and cancellations until the lazy entry starts listening.
// A null frame signals peer shutdown, which MessagePort.close doesn't report.
function endpoint(port: MessagePort, dispose: () => void): ActorPort {
  return {
    post: (value) => port.postMessage(value),
    listen(receive, fail) {
      port.onmessage = ({ data }: MessageEvent<unknown>) => {
        if (data === null) fail(new Error('Actor worker closed'));
        else receive(data);
      };
      port.onmessageerror = () =>
        fail(new Error('Actor message decoding failed'));
    },
    close() {
      dispose();
      port.close();
    },
  };
}

export function browserActorHost(
  url: string,
  names: ReadonlySet<string>,
  timers: Timers,
  timeoutMs = STARTUP_TIMEOUT_MS
): ActorHost {
  return (name) => {
    if (
      !names.has(name) ||
      !hasWorkers() ||
      typeof MessageChannel === 'undefined'
    )
      return null;
    const worker = startWorker(url, name);
    const { port1, port2 } = new MessageChannel();
    let timer: unknown;
    function clearStartupTimer() {
      if (timer === undefined) return;
      timers.clearTimeout(timer);
      timer = undefined;
    }
    const port = endpoint(port1, () => {
      clearStartupTimer();
      worker.terminate();
    });
    return {
      ...port,
      listen(receive, fail) {
        timer = timers.setTimeout(
          () => fail(new Error('Actor worker startup timed out')),
          timeoutMs
        );
        worker.onerror = () => fail(new Error('Actor worker failed'));
        worker.onmessageerror = () =>
          fail(new Error('Actor worker startup failed'));
        port.listen((value) => {
          // The shared runtime validates the first frame as ready for this name.
          clearStartupTimer();
          receive(value);
        }, fail);
        try {
          worker.postMessage({ name, port: port2 }, [port2]);
        } catch {
          port2.close();
          fail(new Error('Actor worker startup failed'));
        }
      },
    };
  };
}

export function serveActorWorker(
  load: (name: string) => Promise<ActorEntry>
): void {
  globalThis.addEventListener(
    'message',
    ({ data }: MessageEvent<{ name: string; port: MessagePort }>) => {
      const port = endpoint(data.port, () => data.port.postMessage(null));
      void load(data.name)
        .then((entry) => entry(port))
        .catch(port.close);
    },
    { once: true }
  );
}
