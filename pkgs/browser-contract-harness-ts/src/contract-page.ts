import { webPageLifecycle } from '@pkgs/browser-client-ts/web-page-lifecycle';
import { webPrivateFiles } from '@pkgs/browser-client-ts/web-private-files';
import {
  deviceStorageArea,
  tabStorageArea,
} from '@pkgs/browser-client-ts/web-storage-area';
import { webTabChannels } from '@pkgs/browser-client-ts/web-tab-channels';
import { webTabLocks } from '@pkgs/browser-client-ts/web-tab-locks';
import { hasSharedWorkers } from '@pkgs/browser-client-ts/web-tab-workers';
import type { TabChannel } from '@pkgs/browser-root-shared-ts/tab-channels';
import { attempt, hear, nameOf, takeHeard } from './contract-notes';
import { TIMING_STEPS } from './contract-timing';
import { WORKER_STEPS } from './contract-workers';

declare global {
  var answerContract: typeof answer | undefined;
}

export const JOURNAL = 'journal';

type Area = 'device' | 'tab';
type HeldLock = { readonly release: () => void; readonly stop: () => void };

const locks = new Map<string, HeldLock>();
const channels = new Map<string, TabChannel>();
const areas = { device: deviceStorageArea, tab: tabStorageArea };
const page = webPageLifecycle();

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
  page.onLeave((mayReturn) =>
    journal(mayReturn ? 'leave may return' : 'leave')
  );
  page.onReturn((isRestored) => journal(isRestored ? 'restored' : 'shown'));
  page.onFreeze(() => journal('freeze'));
  page.onResume(() => journal('resume'));
}

function take(
  name: string,
  how: { ifAvailable?: boolean; isStopped?: boolean }
) {
  const { promise, resolve } = Promise.withResolvers<void>();
  const stopping = new AbortController();
  if (how.isStopped === true) stopping.abort();
  locks.set(name, { release: resolve, stop: () => stopping.abort() });
  const options =
    how.ifAvailable === true
      ? { ifAvailable: true }
      : { signal: stopping.signal };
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

function followInJournal(key: string): void {
  deviceStorageArea.onChangeElsewhere((changed) => {
    if (changed === key) journal(`heard ${key}`);
  });
  page.onReturn(() => journal(`reads ${String(deviceStorageArea.get(key))}`));
}

const STEPS = {
  heard: takeHeard,
  journal: () => deviceStorageArea.get(JOURNAL) ?? '',
  has: () => ({
    sharedWorkers: hasSharedWorkers(),
    locks: webTabLocks() !== null,
    channels: webTabChannels() !== null,
    announcesFreezing: page.announcesFreezing(),
    originFiles: webPrivateFiles() !== null,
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
  follow: followInJournal,
  take,
  release: (name: string) => locks.get(name)?.release(),
  releaseWhenLeaving: (name: string) =>
    void page.onLeave(() => locks.get(name)?.release()),
  stopWhenLeaving: (name: string) =>
    void page.onLeave(() => locks.get(name)?.stop()),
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
  ...WORKER_STEPS,
  ...TIMING_STEPS,
} as const;

function answer(step: string, args: readonly unknown[]): unknown {
  const work: unknown = Reflect.get(STEPS, step);
  if (typeof work !== 'function') throw new Error(`no step is called ${step}`);
  return Reflect.apply(work, STEPS, args);
}

keepJournal();
globalThis.answerContract = answer;
