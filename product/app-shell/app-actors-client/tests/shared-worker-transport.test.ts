import { afterEach, expect, test } from 'bun:test';
import { browserActorHost } from '@platform/browser-client/actor-transport';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';

type WorkerMessage =
  | { name: string; port: MessagePort }
  | { name: string; warm: true };

class FakeWorker {
  static instances: FakeWorker[] = [];
  readonly messages: WorkerMessage[] = [];
  terminated = false;
  onerror: ((event: unknown) => void) | null = null;
  onmessageerror: ((event: unknown) => void) | null = null;
  constructor(
    readonly url: string | URL,
    readonly options?: WorkerOptions
  ) {
    FakeWorker.instances.push(this);
  }
  postMessage(message: WorkerMessage) {
    this.messages.push(message);
  }
  terminate() {
    this.terminated = true;
  }
}

const originalWorker = globalThis.Worker;

afterEach(() => {
  FakeWorker.instances = [];
  Reflect.set(globalThis, 'Worker', originalWorker);
});

function installFakeWorker() {
  FakeWorker.instances = [];
  Reflect.set(globalThis, 'Worker', FakeWorker);
  return FakeWorker.instances;
}

test('multiplexes multiple shared actors onto one worker and tears down after idle', async () => {
  const workers = installFakeWorker();
  const { clock, timers } = createHarnessClock();
  const host = browserActorHost(
    '/actor-worker.js',
    new Set(['sync-decode', 'sync-wire', 'telemetry-batch']),
    timers,
    { shared: new Set(['sync-decode', 'sync-wire', 'telemetry-batch']) }
  );

  const a = host('sync-decode');
  const b = host('sync-wire');
  expect(a).not.toBeNull();
  expect(b).not.toBeNull();

  a?.listen(
    () => undefined,
    () => undefined
  );
  b?.listen(
    () => undefined,
    () => undefined
  );

  await Promise.resolve();
  expect(workers).toHaveLength(1);
  expect(workers[0]?.options?.name).toBe('shared');
  expect(workers[0]?.messages.map((m) => m.name)).toEqual([
    'sync-decode',
    'sync-wire',
  ]);

  const first = workers[0]?.messages[0];
  const closed = new Promise<unknown>((resolve) => {
    if (first && 'port' in first) {
      first.port.onmessage = ({ data }) => resolve(data);
    }
  });

  a?.close();
  expect(await closed).toBeNull();
  expect(workers[0]?.terminated).toBe(false);

  b?.close();
  expect(workers[0]?.terminated).toBe(false);

  clock.advance(14_999);
  expect(workers[0]?.terminated).toBe(false);

  clock.advance(1);
  expect(workers[0]?.terminated).toBe(true);

  host.dispose();
});

test('fails all active shared sessions on worker error and restarts cleanly', async () => {
  const workers = installFakeWorker();
  const { timers } = createHarnessClock();
  const host = browserActorHost(
    '/actor-worker.js',
    new Set(['sync-decode', 'hub-decode']),
    timers,
    { shared: new Set(['sync-decode', 'hub-decode']) }
  );

  const errors: string[] = [];
  const a = host('sync-decode');
  const b = host('hub-decode');
  a?.listen(
    () => undefined,
    (error) => errors.push(`a:${error.message}`)
  );
  b?.listen(
    () => undefined,
    (error) => errors.push(`b:${error.message}`)
  );
  await Promise.resolve();

  workers[0]?.onerror?.({});
  expect(workers[0]?.terminated).toBe(true);
  expect(errors).toEqual(['a:Actor worker failed', 'b:Actor worker failed']);

  const c = host('sync-decode');
  c?.listen(
    () => undefined,
    () => undefined
  );
  await Promise.resolve();
  expect(workers).toHaveLength(2);
  expect(workers[1]?.terminated).toBe(false);

  host.dispose();
  expect(workers[1]?.terminated).toBe(true);
});

test('warm preloads on the shared worker and pressure shortens idle teardown', () => {
  const workers = installFakeWorker();
  const { clock, timers } = createHarnessClock();
  const host = browserActorHost(
    '/actor-worker.js',
    new Set(['sync-decode', 'sync-wire']),
    timers,
    { shared: new Set(['sync-decode', 'sync-wire']) }
  );

  host.warm('sync-decode');
  host.warm('sync-wire');
  expect(workers).toHaveLength(1);
  expect(workers[0]?.messages).toEqual([
    { name: 'sync-decode', warm: true },
    { name: 'sync-wire', warm: true },
  ]);

  host.setPressure(true);
  clock.advance(1_999);
  expect(workers[0]?.terminated).toBe(false);
  clock.advance(1);
  expect(workers[0]?.terminated).toBe(true);

  host.dispose();
});
