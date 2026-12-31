import { present } from '@platform/assert-shared/present';
import type { Disk } from '@platform/device-model-harness/device-disk';
import { newDisk } from '@platform/device-model-harness/device-disk';
import type { Answer } from '@platform/device-model-harness/device-link';
import {
  CONNECTION_GONE,
  linkDevice,
} from '@platform/device-model-harness/device-link';
import { HttpNetworkError } from '@platform/http-client-shared/http-network-error';
import type { MutateResult } from '@platform/sync-engine-shared/mutations-types';
import type { QueryState } from '@platform/sync-engine-snapshots-client/query-state';
import type { JsonValue } from '@platform/test-runtime-shared/json';
import type {
  Probe,
  Trouble,
} from '@product/command-contents-harness/connection';
import {
  connectionsTo,
  NO_TROUBLE,
} from '@product/command-contents-harness/connection';
import type { Contents, Row } from '@product/command-contents-harness/database';
import type { Device } from '@product/command-contents-harness/people';
import { NOBODY } from '@product/command-contents-harness/people';
import type { World } from '@product/command-scenarios-harness/world';
import { signInOf } from '@product/command-scenarios-harness/world';
import { inVirtualTime } from '@product/product-server-harness/in-virtual-time';
import { tokenOf } from '@product/product-server-harness/requests';
import {
  anotherServer,
  nowOn,
  reread,
} from '@product/product-server-harness/stage';
import type { Asked } from '@product/question-scenarios-harness/questions';
import {
  computedQuestion,
  keyOf,
  questionNamed,
} from '@product/question-scenarios-harness/questions';
import type { Reply } from '@product/question-scenarios-harness/replies';
import type { DeviceApp } from './device-app';
import { everyModuleIsLoaded, startApp } from './device-app';

export type Screen = {
  readonly asked: Asked;
  readonly value: (() => QueryState<unknown>) | null;
  readonly leave: () => void;
};

export type Phone = {
  readonly device: Device;
  readonly disk: Disk;
  readonly screens: Map<string, Screen>;
  readonly visited: Map<string, Asked>;
  app: DeviceApp | null;
  wasOpened: boolean;
  isOnline: boolean;
  isShown: boolean;
  clockIsOffByMs: number;
};

export type Outcome =
  | { readonly kind: 'waits' }
  | { readonly kind: 'told'; readonly result: MutateResult }
  | { readonly kind: 'fails'; readonly error: unknown };

export type Errand = {
  readonly device: Device;
  readonly name: string;
  readonly args: JsonValue;
  readonly app: DeviceApp;
  outcome: Outcome;
};

export type LocalRows = ReadonlyMap<string, ReadonlyMap<string, Row>>;

export type View = {
  readonly device: Device;
  readonly asked: Asked;
  readonly current: Reply;
  readonly state: QueryState<unknown> | null;
  readonly rows: LocalRows;
};

export type Standing = {
  readonly device: Device;
  readonly isConnected: boolean;
  readonly pending: number;
  readonly mayWait: number;
};

export type Holding = {
  readonly device: Device;
  readonly rows: LocalRows;
};

export type Checkpoint = {
  readonly atMs: number;
  readonly contents: Contents;
  readonly holdings: readonly Holding[];
  readonly views: readonly View[];
  readonly standings: readonly Standing[];
  readonly errands: readonly Errand[];
};

type Memory = {
  next: Trouble;
  readonly watched: Set<'save' | 'question'>;
  stops: number;
  outages: number;
  breaks: number;
  hides: number;
  clockChanges: number;
  aimedChanges: number;
  isHubAway: boolean;
  isDatabaseAway: boolean;
  numbersUnreadAtMs: number | null;
};

export type OwnFailure = { readonly device: Device; readonly message: string };

export type Apps = {
  readonly phones: ReadonlyMap<string, Phone>;
  readonly errands: Errand[];
  readonly failures: string[];
  readonly ownFailures: OwnFailure[];
  readonly everKnown: Map<string, Set<string>>;
  readonly checkpoints: Checkpoint[];
  readonly memory: Memory;
};

export type AppWorld = World & { readonly apps: Apps };

const newPhone = (device: Device): Phone => ({
  device,
  disk: newDisk(),
  screens: new Map(),
  visited: new Map(),
  app: null,
  wasOpened: false,
  isOnline: true,
  isShown: true,
  clockIsOffByMs: 0,
});

const noMemories = (): Memory => ({
  next: NO_TROUBLE,
  watched: new Set(),
  stops: 0,
  outages: 0,
  breaks: 0,
  hides: 0,
  clockChanges: 0,
  aimedChanges: 0,
  isHubAway: false,
  isDatabaseAway: false,
  numbersUnreadAtMs: null,
});

function hubFollows({ stage, faults }: World, memory: Memory): void {
  const { way } = stage.place.hub;
  way.isBlocked = () => {
    const isAway = memory.isHubAway;
    memory.isHubAway = false;
    faults.visit('nextNoticeFindsNoHub', [], isAway);
    return isAway;
  };
  way.isDatabaseAway = () => {
    const isAway = memory.isDatabaseAway;
    memory.isDatabaseAway = false;
    if (isAway) memory.numbersUnreadAtMs = nowOn(stage);
    faults.visit('hubFindsNoDatabase', [], isAway);
    return isAway;
  };
}

export async function openAppWorld(world: World): Promise<AppWorld> {
  await everyModuleIsLoaded();
  const phones = new Map(
    world.point.devices
      .filter(({ name }) => name !== NOBODY)
      .map((device) => [device.name, newPhone(device)])
  );
  const memory = noMemories();
  hubFollows(world, memory);
  world.stage.session.onDispose(() => {
    for (const { app, disk } of phones.values()) {
      app?.kill();
      disk.file.close();
    }
  });
  return {
    ...world,
    apps: {
      phones,
      errands: [],
      failures: [],
      ownFailures: [],
      everKnown: new Map(),
      checkpoints: [],
      memory,
    },
  };
}

export const phoneOf = ({ apps }: AppWorld, name: string): Phone =>
  present(apps.phones.get(name), `a phone of ${name}`);

export type Running = Phone & { readonly app: DeviceApp };

const isRunning = (phone: Phone): phone is Running => phone.app !== null;

export const runningPhones = ({ apps }: AppWorld): readonly Running[] =>
  [...apps.phones.values()].filter(isRunning);

function howToAnswer(
  { memory, apps, faults }: AppWorld,
  request: Request
): readonly [Trouble, Probe | undefined] {
  const isSave = new URL(request.url).pathname.endsWith('/mutations');
  if (request.method !== 'POST') return [NO_TROUBLE, undefined];
  const { next } = isSave ? memory : apps.memory;
  if (isSave) memory.next = NO_TROUBLE;
  else apps.memory.next = NO_TROUBLE;
  const isWatched = apps.memory.watched.delete(isSave ? 'save' : 'question');
  return [
    next.kind === 'arrives twice' ? NO_TROUBLE : next,
    isWatched
      ? { recorder: faults, background: false, isQuestion: !isSave }
      : undefined,
  ];
}

async function askServer(world: AppWorld, request: Request): Promise<Answer> {
  const { stage, parts, apps } = world;
  const { hub, rooms, files, database } = stage.place;
  const { open, stopped, struck, retrying } = connectionsTo(
    database,
    ...howToAnswer(world, request)
  );
  const { service } = stage.server;
  const served = await service.on(
    { connect: () => parts.connection(open()), hub, rooms, files, retrying },
    () => Promise.race([service.serve(request), stopped.then(() => null)])
  );
  if (served === null) {
    if (stage.server.service === service) {
      const { server } = await anotherServer(world, stage);
      stage.server.service = server.service;
    }
    throw new HttpNetworkError(SERVER_STOPPED);
  }
  const { status, text, afterwards } = served;
  void afterwards.then((failures) => {
    if (!struck()) apps.failures.push(...failures);
  });
  return { status, text };
}

const SERVER_STOPPED = 'the server stopped';
const ANSWERED_WITH_A_FAILURE = / failed \(\d{3}\)|^auth:|^rate_limited:/;

const cameFromOutside = (message: string): boolean =>
  message === SERVER_STOPPED ||
  message === CONNECTION_GONE ||
  ANSWERED_WITH_A_FAILURE.test(message);

function hearFailures({ apps }: AppWorld, device: Device, app: DeviceApp) {
  const { status } = app.engine;
  const hear = ({ lastError: message }: { lastError: string | null }) => {
    if (message !== null && !cameFromOutside(message))
      apps.ownFailures.push({ device, message });
  };
  status.subscribe(hear);
  hear(status.getSnapshot());
}

export async function appOn(world: AppWorld, phone: Phone): Promise<DeviceApp> {
  if (phone.app !== null) return phone.app;
  const { stage, parts } = world;
  const { session, place } = stage;
  const { device, disk, isOnline } = phone;
  const link = linkDevice(session, {
    ask: (request) => askServer(world, request),
    hub: place.hub,
    answered: (isLost) => {
      world.faults.visit('answerIsLostOnTheWay', [device.name], isLost);
    },
  });
  if (!isOnline) link.goDown();
  const token = (): string | null => {
    const signIn = signInOf(world, device);
    return signIn === null ? null : tokenOf(device.person, signIn.session);
  };
  const clock = {
    now: () => session.ports.clock.now() + phone.clockIsOffByMs,
  };
  const app = await inVirtualTime(session, () =>
    startApp({ session, clock, device, disk, token, parts }, link)
  );
  hearFailures(world, device, app);
  phone.app = app;
  phone.wasOpened = true;
  phone.isShown = true;
  return app;
}

export function closeApp(phone: Phone): void {
  phone.app?.kill();
  phone.app = null;
  phone.screens.clear();
}

export async function openScreen(
  world: AppWorld,
  phone: Phone,
  asked: Asked
): Promise<void> {
  const { engine } = await appOn(world, phone);
  const { screens } = phone;
  const key = keyOf(asked);
  phone.visited.set(key, asked);
  if (screens.has(key)) return;
  if (questionNamed(asked.question).isComputed) {
    const watch = engine.openQuery(
      computedQuestion(asked.question),
      asked.params
    );
    const leave = watch.subscribe(() => undefined);
    screens.set(key, { asked, value: watch.getSnapshot, leave });
    return;
  }
  const { unsubscribe } = engine.subscribeQuery(
    asked.question,
    Object(asked.params)
  );
  screens.set(key, { asked, value: null, leave: unsubscribe });
}

export async function giveErrand(
  world: AppWorld,
  phone: Phone,
  { name, args }: Pick<Errand, 'name' | 'args'>
): Promise<Errand> {
  const { stage, apps } = world;
  const app = await appOn(world, phone);
  const errand: Errand = {
    device: phone.device,
    name,
    args,
    app,
    outcome: { kind: 'waits' },
  };
  apps.errands.push(errand);
  const { outcome } = await inVirtualTime(stage.session, () =>
    app.give(name, args)
  );
  void outcome.then(
    (result) => {
      errand.outcome = { kind: 'told', result };
    },
    (error: unknown) => {
      errand.outcome = { kind: 'fails', error };
    }
  );
  return errand;
}

const LOOKS_FOR_AN_ANSWER = 10;
const BETWEEN_LOOKS_MS = 200;

export async function answered(
  { stage }: AppWorld,
  errand: Errand
): Promise<void> {
  for (let look = 0; look < LOOKS_FOR_AN_ANSWER; look += 1) {
    if (errand.outcome.kind !== 'waits') return;
    await stage.session.advanceTime(BETWEEN_LOOKS_MS);
  }
}

export function lookAtServer(world: AppWorld): void {
  const { memory, stage, apps } = world;
  const before = memory.contents;
  memory.contents = reread(stage.place, before);
  for (const [name, rows] of memory.contents) {
    const known = apps.everKnown.get(name) ?? new Set<string>();
    if (known.size > 0 && before.get(name) === rows) continue;
    for (const id of rows.keys()) known.add(id);
    apps.everKnown.set(name, known);
  }
}
