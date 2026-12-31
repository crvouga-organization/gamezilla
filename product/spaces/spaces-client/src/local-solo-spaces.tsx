import { deferredModule } from '@platform/async-client/deferred-component';
import { asKeyword } from '@platform/keyword-shared/keyword';
import { useKvOptional } from '@platform/kv-client/solid';
import type { Kv, KvRecord } from '@platform/kv-shared/interface';
import { isDecision } from '@platform/policy-shared/decision';
import type {
  ClientTransport,
  ClientTransportHandlers,
} from '@platform/room-shared/transport';
import type { MutationClient } from '@platform/sync-engine-client/create-mutation-client';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { useOptionalClientEnv } from '@product/app-env-client/client-env-context';
import { useMyAccountId } from '@product/auth-client/use-current-user';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createContext,
  createSignal,
  useContext,
} from 'solid-js';
import { useHostingInvite } from './hosting-invite';
import {
  type SpaceAdmissionsInFlight,
  useSpaceAdmissionsInFlight,
} from './space-admissions-in-flight';

const SOLO_SPACES_KEY = asKeyword('spaces.local-solo/v1');
const SOLO_SPACES_ATTR = asKeyword('spaces.local-solo/entries');

const START_SPACE_MUTATION = deferredModule(
  () => import('@product/spaces-shared/start-space-mutation')
);
const RENAME_SPACE_MUTATION = deferredModule(
  () => import('@product/spaces-shared/space-settings-mutations')
);

export type LocalSoloSpaceEntry = {
  readonly accountId: string;
  readonly title: string | null;
  readonly stopped?: boolean | undefined;
};

export type LocalSoloPromotionOutcome = 'promoted' | 'removed';

export type PromoteSoloSpaceDeps = {
  readonly mutationClient: MutationClient;
  readonly admissions: SpaceAdmissionsInFlight | null;
  readonly onPromoting?: (() => void) | undefined;
  readonly onLimited?:
    | ((decision: ReturnType<typeof decisionOf>) => void)
    | undefined;
};

export type LocalSoloSpaces = {
  readonly ready: Accessor<boolean>;
  readonly whenReady: () => Promise<void>;
  readonly isLocal: (spaceId: string) => boolean;
  readonly isActiveLocal: (spaceId: string) => boolean;
  readonly register: (spaceId: string, accountId: string) => Promise<void>;
  readonly setTitle: (spaceId: string, title: string | null) => Promise<void>;
  readonly markStopped: (spaceId: string) => Promise<void>;
  readonly remove: (spaceId: string) => Promise<void>;
  readonly waitUntilPromoted: (
    spaceId: string
  ) => Promise<LocalSoloPromotionOutcome>;
  readonly promote: (
    spaceId: string,
    reason: string,
    deps: PromoteSoloSpaceDeps
  ) => Promise<void>;
};

function decisionOf(meta: unknown) {
  if (typeof meta !== 'object' || meta === null || !('decision' in meta)) {
    return null;
  }
  return isDecision(meta.decision) ? meta.decision : null;
}

function readOwnField(value: object, key: string): unknown {
  return Object.getOwnPropertyDescriptor(value, key)?.value;
}

function isPlainRecord(value: unknown): value is object {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseEntry(value: unknown): LocalSoloSpaceEntry | null {
  if (!isPlainRecord(value)) return null;
  const accountId = readOwnField(value, 'accountId');
  const title = readOwnField(value, 'title');
  const stopped = readOwnField(value, 'stopped');
  const validTitle = title === null || typeof title === 'string';
  const validStopped = stopped === undefined || typeof stopped === 'boolean';
  if (typeof accountId !== 'string' || accountId.length === 0) return null;
  if (!validTitle || !validStopped) return null;
  return {
    accountId,
    title,
    ...(stopped === true ? { stopped: true } : {}),
  };
}

function parseEntries(
  raw: KvRecord | null
): ReadonlyMap<string, LocalSoloSpaceEntry> {
  if (raw === null) return new Map();
  const payload = raw[SOLO_SPACES_ATTR];
  if (
    typeof payload !== 'object' ||
    payload === null ||
    Array.isArray(payload)
  ) {
    return new Map();
  }
  const parsed = new Map<string, LocalSoloSpaceEntry>();
  for (const [spaceId, rawEntry] of Object.entries(payload)) {
    const entry = spaceId.length > 0 ? parseEntry(rawEntry) : null;
    if (entry !== null) parsed.set(spaceId, entry);
  }
  return parsed;
}

function serializeEntries(
  entries: ReadonlyMap<string, LocalSoloSpaceEntry>
): KvRecord {
  const plain: Record<string, LocalSoloSpaceEntry> = {};
  for (const [spaceId, entry] of entries) {
    plain[spaceId] = {
      accountId: entry.accountId,
      title: entry.title,
      ...(entry.stopped === true ? { stopped: true } : {}),
    };
  }
  return { [SOLO_SPACES_ATTR]: plain };
}

type WaiterMap = Map<string, Set<(outcome: LocalSoloPromotionOutcome) => void>>;

function settleWaiters(
  waiters: WaiterMap,
  spaceId: string,
  outcome: LocalSoloPromotionOutcome
): void {
  const listeners = waiters.get(spaceId);
  if (listeners === undefined) return;
  waiters.delete(spaceId);
  for (const listener of listeners) listener(outcome);
}

type SoloSpacesState = {
  readonly kv: Kv | null;
  readonly accountId: Accessor<string | null>;
  readonly waiters: WaiterMap;
  readonly inFlight: Map<string, Promise<void>>;
  currentEntries: Map<string, LocalSoloSpaceEntry>;
  readonly setEntries: (next: ReadonlyMap<string, LocalSoloSpaceEntry>) => void;
  readonly setReady: (ready: boolean) => void;
  hydration: Promise<void>;
};

function ownedByAccount(
  entry: LocalSoloSpaceEntry | undefined,
  activeAccount: string | null
): entry is LocalSoloSpaceEntry {
  return (
    entry !== undefined &&
    (activeAccount === null || entry.accountId === activeAccount)
  );
}

async function commitEntries(
  state: SoloSpacesState,
  next: Map<string, LocalSoloSpaceEntry>
): Promise<void> {
  state.currentEntries = next;
  state.setEntries(new Map(next));
  if (state.kv !== null) {
    await state.kv.put(SOLO_SPACES_KEY, serializeEntries(next));
  }
}

function startHydration(state: SoloSpacesState): Promise<void> {
  if (state.kv === null) return Promise.resolve();
  return state.kv
    .get(SOLO_SPACES_KEY)
    .then((raw) => {
      const merged = new Map(parseEntries(raw));
      for (const [id, entry] of state.currentEntries) merged.set(id, entry);
      state.currentEntries = merged;
      state.setEntries(new Map(merged));
      state.setReady(true);
    })
    .catch(() => {
      state.setReady(true);
    });
}

async function promoteSoloEntry(
  state: SoloSpacesState,
  spaceId: string,
  deps: PromoteSoloSpaceDeps
): Promise<void> {
  await state.hydration;
  const entry = state.currentEntries.get(spaceId);
  if (entry === undefined || entry.stopped === true) return;
  if (!ownedByAccount(entry, state.accountId())) return;
  deps.onPromoting?.();
  const { startSpaceMutation } = await START_SPACE_MUTATION.load();
  const result = await deps.mutationClient.mutate(startSpaceMutation, {
    spaceId,
  });
  if (!result.ok) {
    const decision = decisionOf(result.failures[0]?.meta);
    if (decision !== null && !decision.allowed) deps.onLimited?.(decision);
    throw new Error(result.failures[0]?.message);
  }
  deps.admissions?.recordStart(spaceId, result.mutationId);
  const savedTitle = entry.title?.trim() ?? '';
  if (savedTitle.length > 0) {
    const { renameSpaceMutation } = await RENAME_SPACE_MUTATION.load();
    await deps.mutationClient
      .mutate(renameSpaceMutation, { spaceId, title: savedTitle })
      .catch(() => undefined);
  }
  const next = new Map(state.currentEntries);
  next.delete(spaceId);
  await commitEntries(state, next);
  settleWaiters(state.waiters, spaceId, 'promoted');
}

async function waitForSoloPromotion(
  state: SoloSpacesState,
  spaceId: string
): Promise<LocalSoloPromotionOutcome> {
  await state.hydration;
  const entry = state.currentEntries.get(spaceId);
  if (!ownedByAccount(entry, state.accountId())) return 'promoted';
  if (entry.stopped === true) return 'removed';
  return new Promise((resolve) => {
    const set =
      state.waiters.get(spaceId) ??
      new Set<(outcome: LocalSoloPromotionOutcome) => void>();
    set.add(resolve);
    state.waiters.set(spaceId, set);
  });
}

async function updateEntry(
  state: SoloSpacesState,
  spaceId: string,
  updater: (existing: LocalSoloSpaceEntry) => LocalSoloSpaceEntry
): Promise<void> {
  await state.hydration;
  const existing = state.currentEntries.get(spaceId);
  if (existing === undefined) return;
  const next = new Map(state.currentEntries);
  next.set(spaceId, updater(existing));
  await commitEntries(state, next);
}

function promoteOnce(
  state: SoloSpacesState,
  spaceId: string,
  deps: PromoteSoloSpaceDeps
): Promise<void> {
  const existing = state.inFlight.get(spaceId);
  if (existing !== undefined) return existing;
  const task = promoteSoloEntry(state, spaceId, deps).finally(() => {
    state.inFlight.delete(spaceId);
  });
  state.inFlight.set(spaceId, task);
  return task;
}

export function createLocalSoloSpaces(
  kv: Kv | null,
  accountId: Accessor<string | null>
): LocalSoloSpaces {
  const [entries, setEntries] = createSignal<
    ReadonlyMap<string, LocalSoloSpaceEntry>
  >(new Map());
  const [ready, setReady] = createSignal(kv === null);
  const state: SoloSpacesState = {
    kv,
    accountId,
    waiters: new Map(),
    inFlight: new Map(),
    currentEntries: new Map(),
    setEntries,
    setReady,
    hydration: Promise.resolve(),
  };
  state.hydration = startHydration(state);
  return {
    ready,
    whenReady: () => state.hydration,
    isLocal: (id) => ownedByAccount(entries().get(id), accountId()),
    isActiveLocal: (id) => {
      const entry = entries().get(id);
      return ownedByAccount(entry, accountId()) && entry.stopped !== true;
    },
    register: async (spaceId, ownerAccountId) => {
      await state.hydration;
      const next = new Map(state.currentEntries);
      next.set(spaceId, { accountId: ownerAccountId, title: null });
      await commitEntries(state, next);
    },
    setTitle: (spaceId, title) =>
      updateEntry(state, spaceId, (existing) => ({ ...existing, title })),
    markStopped: async (spaceId) => {
      await updateEntry(state, spaceId, (existing) => ({
        ...existing,
        stopped: true,
      }));
      settleWaiters(state.waiters, spaceId, 'removed');
    },
    remove: async (spaceId) => {
      await state.hydration;
      const next = new Map(state.currentEntries);
      next.delete(spaceId);
      await commitEntries(state, next);
      settleWaiters(state.waiters, spaceId, 'removed');
    },
    waitUntilPromoted: (spaceId) => waitForSoloPromotion(state, spaceId),
    promote: (spaceId, _reason, deps) => promoteOnce(state, spaceId, deps),
  };
}

type GatedTransportState = {
  inner: ClientTransport | null;
  connecting: Promise<void> | null;
  destroyed: boolean;
  readonly messageListeners: Set<(raw: unknown) => void>;
  readonly handlerListeners: Set<ClientTransportHandlers>;
  readonly cleanups: (() => void)[];
};

function attachInnerListeners(
  state: GatedTransportState,
  created: ClientTransport
): void {
  for (const listener of state.messageListeners) {
    state.cleanups.push(created.subscribe(listener));
  }
  for (const handler of state.handlerListeners) {
    state.cleanups.push(created.onHandlers(handler));
  }
}

function connectGated(
  state: GatedTransportState,
  openInner: () => ClientTransport,
  soloSpaces: LocalSoloSpaces,
  spaceId: string
): Promise<void> {
  if (state.destroyed) return Promise.resolve();
  if (state.inner !== null) return Promise.resolve(state.inner.connect());
  state.connecting ??= soloSpaces
    .waitUntilPromoted(spaceId)
    .then((outcome) => {
      if (state.destroyed || outcome === 'removed') return;
      const created = openInner();
      state.inner = created;
      attachInnerListeners(state, created);
      return created.connect();
    })
    .finally(() => {
      state.connecting = null;
    });
  return state.connecting;
}

export function createSoloGatedRoomTransport(
  openInner: () => ClientTransport,
  soloSpaces: LocalSoloSpaces,
  spaceId: string
): ClientTransport {
  const state: GatedTransportState = {
    inner: null,
    connecting: null,
    destroyed: false,
    messageListeners: new Set(),
    handlerListeners: new Set(),
    cleanups: [],
  };
  const connect = () => connectGated(state, openInner, soloSpaces, spaceId);
  return {
    get isConnected() {
      return state.inner?.isConnected ?? false;
    },
    connect,
    sendJson: (payload) => state.inner?.sendJson(payload),
    subscribe: (handler) => {
      if (state.inner !== null) return state.inner.subscribe(handler);
      state.messageListeners.add(handler);
      return () => {
        state.messageListeners.delete(handler);
      };
    },
    onHandlers: (handlers) => {
      if (state.inner !== null) return state.inner.onHandlers(handlers);
      state.handlerListeners.add(handlers);
      return () => {
        state.handlerListeners.delete(handlers);
      };
    },
    destroy: () => {
      state.destroyed = true;
      for (const stop of state.cleanups.splice(0)) stop();
      state.messageListeners.clear();
      state.handlerListeners.clear();
      state.inner?.destroy();
    },
    probeLiveness: () => {
      state.inner?.probeLiveness?.();
    },
    reconnect: () => {
      if (state.inner !== null) state.inner.reconnect?.();
      else void connect().catch(() => undefined);
    },
  };
}

const LocalSoloSpacesContext = createContext<LocalSoloSpaces | null>(null);

export function LocalSoloSpacesProvider(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const kv = useKvOptional() ?? null;
  const accountId = useMyAccountId();
  const store = createLocalSoloSpaces(kv, accountId);
  return (
    <LocalSoloSpacesContext value={store}>
      {props.children}
    </LocalSoloSpacesContext>
  );
}

export function useOptionalLocalSoloSpaces(): LocalSoloSpaces | null {
  return useContext(LocalSoloSpacesContext);
}

export function usePromoteSoloSpace(): (
  spaceId: string,
  reason: string
) => Promise<void> {
  const soloSpaces = useOptionalLocalSoloSpaces();
  const env = useOptionalClientEnv();
  const mutationClient = useMutationClient();
  const admissions = useSpaceAdmissionsInFlight();
  const invite = useHostingInvite();
  return async (spaceId: string, reason: string): Promise<void> => {
    if (soloSpaces === null) return;
    await soloSpaces.promote(spaceId, reason, {
      mutationClient,
      admissions,
      onPromoting: () => env?.serverDemand?.need(reason),
      onLimited: (decision) => {
        if (decision !== null) invite.offer(decision);
      },
    });
  };
}
