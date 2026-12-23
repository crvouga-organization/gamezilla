import { webPageLifecycle } from '@pkgs/browser-client-ts/web-page-lifecycle';
import {
  deviceStorageArea,
  tabStorageArea,
} from '@pkgs/browser-client-ts/web-storage-area';
import { webTabChannels } from '@pkgs/browser-client-ts/web-tab-channels';
import { webTabLocks } from '@pkgs/browser-client-ts/web-tab-locks';
import {
  hasSharedWorkers,
  joinSharedWorker,
  startWorker,
} from '@pkgs/browser-client-ts/web-tab-workers';
import type { TabChannel } from '@pkgs/browser-root-shared-ts/tab-channels';
import type { FileStep } from './file-steps';

export const JOURNAL = 'journal';

type Area = 'device' | 'tab';
type HeldLock = { readonly release: () => void; readonly stop: () => void };

const heard: string[] = [];
const locks = new Map<string, HeldLock>();
const channels = new Map<string, TabChannel>();
const joined = new Map<string, SharedWorker>();
const workers = new Map<string, Worker>();
const answers: ((outcomes: unknown) => void)[] = [];
const areas = { device: deviceStorageArea, tab: tabStorageArea };
const page = webPageLifecycle();

function hear(what: string): void {
  heard.push(what);
}

function nameOf(error: unknown): string {
  return error instanceof Error || error instanceof DOMException
    ? error.name
    : String(error);
}

function attempt<T>(work: () => T): T | string {
  try {
    return work();
  } catch (error: unknown) {
    return nameOf(error);
  }
}

function journal(what: string): void {
  hear(what);
  void attempt(() => {
    const before = deviceStorageArea.get(JOURNAL);
    const next = before === null ? what : `${before},${what}`;
    deviceStorageArea.set(JOURNAL, next);
  });
}

function keepJournal(): void {
  page.onVisibility((isHidden) => journal(isHidden ? 'hidden' : 'visible'));
  page.onLeave((mayReturn) => journal(mayReturn ? 'leave may return' : 'leave'));
  page.onReturn((isRestored) => journal(isRestored ? 'restored' : 'shown'));
  page.onFreeze(() => journal('freeze'));
  page.onResume(() => journal('resume'));
}

function take(name: string, how: { ifAvailable?: boolean; isStopped?: boolean }) {
  const { promise, resolve } = Promise.withResolvers<void>();
  const stopping = new AbortController();
  if (how.isStopped === true) stopping.abort();
  locks.set(name, { release: resolve, stop: () => stopping.abort() });
  const options =
    how.ifAvailable === true ? { ifAvailable: true } : { signal: stopping.signal };
  const answer = webTabLocks()?.hold(name, options, (isMine) => {
    hear(`${name}: ${isMine ? 'mine' : 'taken'}`);
    return isMine ? promise : undefined;
  });
  answer?.then(
    () => hear(`${name}: over`),
    (error: unknown) => hear(`${name}: ${nameOf(error)}`)
  );
}

function fillArea(area: Area): string {
  const store = areas[area];
  const block = 'x'.repeat(1 << 20);
  const outcomes = Array.from({ length: 24 }, (_, at) =>
    attempt(() => store.set(`block ${String(at)}`, block))
  );
  const refused = outcomes.find((outcome) => outcome !== undefined);
  return `${String(refused)} after ${String(outcomes.filter((outcome) => outcome === undefined).length)} MiB`;
}

function openChannel(name: string, id: string): void {
  const channel = webTabChannels()?.open(name);
  if (channel === undefined) return;
  channels.set(id, channel);
  channel.listen((data) => hear(`${id} hears ${JSON.stringify(data)}`));
}

function join(id: string, name: string, url: string): void {
  const worker = joinSharedWorker(url, name);
  joined.set(id, worker);
  worker.onerror = () => hear(`${id}: failed`);
  worker.port.onmessage = ({ data }) => hear(`${id}: ${String(data)}`);
  worker.port.start();
}

function start(id: string, url: string): void {
  const worker = startWorker(url, id);
  workers.set(id, worker);
  worker.onerror = (event) => {
    event.preventDefault();
    hear(`${id}: failed`);
  };
  worker.onmessage = ({ data }: MessageEvent<unknown>) => {
    if (Array.isArray(data)) answers.shift()?.(data);
    else hear(`${id}: ${String(data)}`);
  };
}

function askFiles(id: string, steps: readonly FileStep[]): Promise<unknown> {
  return new Promise((resolve) => {
    answers.push(resolve);
    workers.get(id)?.postMessage({ steps });
  });
}

async function orderOfTurns(): Promise<readonly string[]> {
  const order: string[] = [];
  await new Promise<void>((resolve) => {
    setTimeout(() => order.push('timer 5'), 5);
    setTimeout(() => {
      order.push('timer 0');
      queueMicrotask(() => order.push('microtask of timer 0'));
    }, 0);
    setTimeout(() => order.push('second timer 0'), 0);
    setTimeout(() => order.push('negative timer'), -5);
    const stopped = setTimeout(() => order.push('stopped timer'), 0);
    clearTimeout(stopped);
    queueMicrotask(() => order.push('microtask'));
    order.push('now');
    setTimeout(resolve, 30);
  });
  return order;
}

function remind(ms: number): void {
  setTimeout(() => hear('reminded'), ms);
}

async function paceOfNestedTimers(): Promise<string> {
  const before = performance.now();
  for (let turn = 0; turn < 12; turn += 1)
    await new Promise((resolve) => setTimeout(resolve, 0));
  return performance.now() - before >= 20 ? 'held back' : 'at once';
}

async function paceOfTimers(): Promise<string> {
  const nap = () => new Promise((resolve) => setTimeout(resolve, 10));
  await nap();
  const before = performance.now();
  await nap();
  await nap();
  return performance.now() - before > 1_500 ? 'once a second' : 'at once';
}

const STEPS = {
  heard: () => heard.splice(0),
  journal: () => deviceStorageArea.get(JOURNAL) ?? '',
  has: () => ({
    sharedWorkers: hasSharedWorkers(),
    locks: webTabLocks() !== null,
    channels: webTabChannels() !== null,
    announcesFreezing: page.announcesFreezing(),
    originFiles: typeof navigator.storage?.getDirectory === 'function',
  }),
  isHidden: () => page.isHidden(),
  set: (area: Area, key: string, value: string) =>
    attempt(() => areas[area].set(key, value)) ?? 'kept',
  get: (area: Area, key: string) => attempt(() => areas[area].get(key)),
  remove: (area: Area, key: string) => attempt(() => areas[area].remove(key)),
  keys: (area: Area) => attempt(() => [...areas[area].keys()].sort()),
  fill: fillArea,
  watch: () =>
    void deviceStorageArea.onChangeElsewhere((key) => hear(`changed ${key}`)),
  take,
  release: (name: string) => locks.get(name)?.release(),
  stop: (name: string) => locks.get(name)?.stop(),
  held: async () => [...((await webTabLocks()?.held()) ?? [])].sort(),
  open: openChannel,
  post: (id: string, data: unknown) =>
    attempt(() => channels.get(id)?.post(data)) ?? 'sent',
  postFunction: (id: string) =>
    attempt(() => channels.get(id)?.post(() => undefined)) ?? 'sent',
  close: (id: string) => channels.get(id)?.close(),
  postWhenLeaving: (id: string) =>
    void page.onLeave(() => channels.get(id)?.post('goodbye')),
  join,
  tell: (id: string, data: string) => joined.get(id)?.port.postMessage(data),
  leavePort: (id: string) => joined.get(id)?.port.close(),
  start,
  terminate: (id: string) => workers.get(id)?.terminate(),
  files: askFiles,
  orderOfTurns,
  paceOfTimers,
  paceOfNestedTimers,
  remind,
} as const;

function answer(step: string, args: readonly unknown[]): unknown {
  const work: unknown = Reflect.get(STEPS, step);
  if (typeof work !== 'function') throw new Error(`no step is called ${step}`);
  return Reflect.apply(work, STEPS, args);
}

keepJournal();
Reflect.set(globalThis, 'answerContract', answer);
