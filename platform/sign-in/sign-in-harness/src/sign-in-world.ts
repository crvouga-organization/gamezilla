import { assert } from '@platform/assert-shared/singleton';
import { startActor } from '@platform/sign-in-inhouse-harness/actor';
import { createAuthModel } from '@platform/sign-in-inhouse-harness/model';
import { startStore } from '@platform/sign-in-inhouse-harness/nodes';
import {
  DIRECTORIES,
  emailOfEntry,
} from '@platform/sign-in-inhouse-harness/providers';
import type {
  ActorState,
  AuthFabric,
  AuthStore,
  AuthSurface,
} from '@platform/sign-in-inhouse-harness/types';
import type { PasskeyKeychainEmulator } from '@platform/sign-in-inhouse-server/passkey-keychain-emulator';
import { createPasskeyKeychainEmulator } from '@platform/sign-in-inhouse-server/passkey-keychain-emulator';
import { AUTH_PENDING_LINK_TTL_MS } from '@platform/sign-in-inhouse-shared/auth-constants';
import type { AuthClientStorage } from '@platform/sign-in-inhouse-shared/bearer-token-store';
import { createInMemoryAuthClientStorage } from '@platform/sign-in-inhouse-shared/bearer-token-store';
import type {
  Serve,
  ServerTrouble,
} from '@platform/sql-client-harness/server-trouble';
import { createServerTrouble } from '@platform/sql-client-harness/server-trouble';
import type { Turnstile } from '@platform/sql-client-harness/turnstile';
import { createTurnstile } from '@platform/sql-client-harness/turnstile';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import {
  createFaultRecorder,
  type FaultRecorder,
} from '@platform/test-runtime-shared/fault-sites';
import { waitQuiescence } from '@platform/test-runtime-shared/idle';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import { adoptAll, adoptSignIns } from './sign-in-adoption';
import { judge } from './sign-in-judge';
import { checkPrediction } from './sign-in-prediction';
import type { Act, Snapshot } from './sign-in-record';
import { takeSnapshot } from './sign-in-record';
import type { LinkTrouble, NoticeBox } from './sign-in-trouble';
import { createLinkTrouble, createNoticeBox } from './sign-in-trouble';
import type { Facts, Performed } from './sign-in-turn';

export type SignInParts = {
  readonly database?: (sql: SqlClient) => SqlClient;
  readonly server?: (serve: Serve) => Serve;
  readonly storage?: (storage: AuthClientStorage) => AuthClientStorage;
  readonly serverClockBehindMs?: number;
  readonly actions?: readonly string[];
};

export type SignInArgs = {
  readonly fabric: AuthFabric;
  readonly devices: number;
  readonly cast: readonly string[];
};

export type Device = {
  readonly storage: AuthClientStorage;
  readonly keychain: PasskeyKeychainEmulator;
  readonly link: LinkTrouble;
  readonly clock: { aheadMs: number };
  unsure: boolean;
};

type Round = {
  readonly acts: Performed[];
  readonly busy: Set<string>;
  readonly opened: Promise<Snapshot>;
  running: number;
  disturbed: boolean;
};

export type SignInWorld = AuthSurface & {
  readonly clients: Map<string, ActorState>;
  readonly devices: Map<string, Device>;
  readonly turnstile: Turnstile;
  readonly faults: FaultRecorder;
  readonly server: ServerTrouble;
  readonly notices: NoticeBox;
  readonly facts: Facts;
  readonly start: (id: string, device: Device) => ActorState;
  readonly proofs: Map<string, string | null>;
  readonly cast: readonly string[];
  readonly trouble: {
    round: Round | null;
    last: Snapshot | null;
    unseen: boolean;
    restarts: number;
  };
};

function nowOf({ session }: AuthSurface): number {
  return session.ports.clock.now();
}

const MOST_TURNS = 500;

async function untilAnswered({ devices }: SignInWorld): Promise<void> {
  for (let turn = 0; turn < MOST_TURNS; turn += 1) {
    await waitQuiescence();
    if (![...devices.values()].some(({ link }) => link.isBusy())) return;
  }
  throw new Error('a request was never answered');
}

async function look(world: SignInWorld): Promise<Snapshot> {
  await untilAnswered(world);
  return await takeSnapshot({
    store: world.store,
    devices: world.clients,
    known: world.facts.tokens,
    atMs: nowOf(world),
  });
}

function noteMail({ store, facts, model }: SignInWorld, atMs: number): void {
  for (const { token } of store.inbox.all())
    if (!facts.mailedAt.has(token)) facts.mailedAt.set(token, atMs);
  for (const [token, { expiresAtMs }] of model.pendings)
    if (!facts.askedAt.has(token))
      facts.askedAt.set(token, expiresAtMs - AUTH_PENDING_LINK_TTL_MS);
}

export async function lookAround(world: SignInWorld): Promise<Snapshot> {
  const { facts, trouble } = world;
  const { last } = trouble;
  if (last !== null && last.atMs === nowOf(world) && !trouble.unseen)
    return last;
  const now = await look(world);
  if (last !== null) judge({ before: last, after: now, acts: [], facts });
  trouble.last = now;
  trouble.unseen = false;
  adoptSignIns(world, now);
  return now;
}

async function closeRound(world: SignInWorld, round: Round): Promise<void> {
  const before = await round.opened;
  const after = await look(world);
  const { facts, trouble, violations } = world;
  judge({ before, after, acts: round.acts, facts });
  if (round.disturbed || round.acts.length > 1) {
    await adoptAll(world, after);
  } else {
    checkPrediction(world, after);
    adoptSignIns(world, after);
  }
  violations.length = 0;
  noteMail(world, after.atMs);
  trouble.last = after;
  trouble.round = null;
  world.server.calm();
  for (const { link } of world.devices.values()) link.calm();
}

export type Undertaking = {
  readonly device: string | null;
  readonly describe: () => Promise<Act> | Act;
  readonly perform: () => Promise<boolean>;
  readonly amend?: () => Partial<Act>;
  readonly unpredictable?: boolean;
};

export async function undertake(
  world: SignInWorld,
  { device, describe, perform, amend, unpredictable }: Undertaking
): Promise<void> {
  const round = (world.trouble.round ??= {
    acts: [],
    busy: new Set(),
    opened: lookAround(world),
    running: 0,
    disturbed: false,
  });
  const flow = device ?? 'outside';
  if (round.busy.has(flow)) return;
  round.busy.add(flow);
  round.running += 1;
  if (unpredictable === true) round.disturbed = true;
  world.turnstile.expect(flow);
  try {
    await round.opened;
    await world.turnstile.start(flow);
    const act = await describe();
    const worked = await perform();
    round.acts.push({ act: { ...act, ...amend?.() }, worked });
  } finally {
    world.turnstile.leave(flow);
    round.running -= 1;
  }
  if (round.running === 0) await closeRound(world, round);
}

function deviceClock(session: Session, clock: Device['clock']): Session {
  const { ports } = session;
  return {
    ...session,
    ports: {
      ...ports,
      clock: { ...ports.clock, now: () => ports.clock.now() + clock.aheadMs },
    },
  };
}

function serverSession(session: Session, behindMs: number): Session {
  return behindMs === 0
    ? session
    : deviceClock(session, { aheadMs: -behindMs });
}

type Setting = {
  readonly session: Session;
  readonly args: SignInArgs;
  readonly parts: SignInParts;
  readonly struck: () => void;
  readonly turnstile: Turnstile;
  readonly faults: FaultRecorder;
};

async function openServer({
  session,
  args,
  parts,
  struck,
  faults,
  turnstile,
}: Setting): Promise<Pick<SignInWorld, 'store' | 'server' | 'notices'>> {
  const running: { store: AuthStore | null } = { store: null };
  const server = createServerTrouble({
    turnstile,
    faults,
    struck,
    restart: async () => await running.store?.restart(),
  });
  const notices = createNoticeBox();
  const store = await startStore(
    serverSession(session.fork('store'), parts.serverClockBehindMs ?? 0),
    {
      fabric: args.fabric,
      faults,
      servedSql: (sql) => server.watch(parts.database?.(sql) ?? sql),
      arriving: (serve) =>
        notices.over(server.over(parts.server?.(serve) ?? serve)),
    }
  );
  running.store = store;
  return { store, server, notices };
}

function openDevices(
  { session, args, parts, struck, turnstile, faults }: Setting,
  store: AuthStore
): Pick<SignInWorld, 'devices' | 'clients' | 'start'> {
  const start = (
    id: string,
    { storage, link, clock, keychain }: Device
  ): ActorState =>
    startActor({
      id,
      store: { ...store, wire: link.over(store.wire) },
      session: deviceClock(session.fork(id), clock),
      storage,
      keychain,
    });
  const devices = new Map<string, Device>();
  const clients = new Map<string, ActorState>();
  for (let index = 0; index < args.devices; index += 1) {
    const id = `c${String(index)}`;
    const storage = createInMemoryAuthClientStorage();
    const device: Device = {
      storage: parts.storage?.(storage) ?? storage,
      keychain: createPasskeyKeychainEmulator(
        session.fork(`${id}-keychain`).ports.createId
      ),
      link: createLinkTrouble({ turnstile, struck, faults, device: id }),
      clock: { aheadMs: 0 },
      unsure: false,
    };
    devices.set(id, device);
    clients.set(id, start(id, device));
  }
  return { devices, clients, start };
}

export async function startSignIn(
  session: Session,
  args: SignInArgs,
  parts: SignInParts
): Promise<SignInWorld> {
  assert.nonNegativeInteger(
    args.devices,
    'device count must be a non-negative integer'
  );
  assert.inRange(args.devices, 0, 1024, 'device count exceeds bound');
  const trouble: SignInWorld['trouble'] = {
    round: null,
    last: null,
    unseen: false,
    restarts: 0,
  };
  const struck = (): void => {
    if (trouble.round !== null) trouble.round.disturbed = true;
  };
  const turnstile = createTurnstile(session.ports.rng.fork('turnstile'));
  const faults = createFaultRecorder();
  const setting = { session, args, parts, struck, turnstile, faults };
  const opened = await openServer(setting);
  return {
    ...opened,
    ...openDevices(setting, opened.store),
    session,
    model: createAuthModel(),
    violations: [],
    directory: {
      google: DIRECTORIES.google.map((entry) => emailOfEntry(entry, 'google')),
      apple: DIRECTORIES.apple.map((entry) => emailOfEntry(entry, 'apple')),
    },
    lastStatus: null,
    turnstile,
    faults,
    facts: {
      tokens: new Set(),
      startedAt: new Map(),
      signedOut: new Set(),
      mailedAt: new Map(),
      mailsUsed: new Set(),
      askedAt: new Map(),
      forwarding: new Map(),
      codes: new Map(),
      deadCodes: new Set(),
      broken: new Map(),
    },
    proofs: new Map(),
    cast: args.cast,
    trouble,
  };
}
