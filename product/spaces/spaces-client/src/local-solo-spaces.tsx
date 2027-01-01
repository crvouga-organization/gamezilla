import { deferredModule } from '@platform/async-client/deferred-component';
import { useKvOptional } from '@platform/kv-client/solid';
import type { Kv } from '@platform/kv-shared/interface';
import type { Decision } from '@platform/policy-shared/decision';
import type { MutationClient } from '@platform/sync-engine-client/create-mutation-client';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import {
  useOptionalClientEnv,
  useSyncEnginePool,
} from '@product/app-env-client/client-env-context';
import type { AppSyncEnginePool } from '@product/app-env-client/sync-engine-pool';
import { useHostingInvite } from '@product/app-module-client/hosting-invite-slot';
import { useMyAccountId } from '@product/auth-client/use-current-user';
import {
  type LocalSoloSpaceEntry,
  marked,
  openSoloSpaceList,
  type SoloEntries,
  type SoloSpaceList,
} from '@product/solo-spaces-client/solo-space-list';
import { roomTopic } from '@product/spaces-shared/space-room-topic';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createContext,
  createSignal,
  onCleanup,
  untrack,
  useContext,
} from 'solid-js';
import {
  type SpaceAdmissionsInFlight,
  useSpaceAdmissionsInFlight,
} from './space-admissions-in-flight';

const SOLO_SPACE_ACTIONS = deferredModule(
  () => import('./local-solo-space-actions')
);

export type LocalSoloPromotionOutcome = 'promoted' | 'removed';

export type PromoteSoloSpaceDeps = {
  readonly mutationClient: MutationClient;
  readonly admissions: SpaceAdmissionsInFlight | null;
  readonly onPromoting?: (() => void) | undefined;
  readonly confirmStart?:
    | ((mutationId: string) => Promise<'confirmed' | 'pending' | 'rejected'>)
    | undefined;
  readonly onLimited?: ((decision: Decision | null) => void) | undefined;
};

export type LocalSoloSpaces = {
  readonly ready: Accessor<boolean>;
  readonly whenReady: () => Promise<void>;
  readonly isLocal: (spaceId: string) => boolean;
  readonly isActiveLocal: (spaceId: string) => boolean;
  readonly isSharing: (spaceId: string) => boolean;
  readonly register: (spaceId: string, accountId: string) => Promise<void>;
  readonly setTitle: (spaceId: string, title: string | null) => Promise<void>;
  readonly markStopped: (spaceId: string) => Promise<void>;
  readonly whileKept: SoloSpaceList['whileKept'];
  readonly waitUntilPromoted: (
    spaceId: string
  ) => Promise<LocalSoloPromotionOutcome>;
  readonly promote: (
    spaceId: string,
    deps: PromoteSoloSpaceDeps
  ) => Promise<void>;
};

function ownedBy(
  entry: LocalSoloSpaceEntry,
  activeAccount: string | null
): boolean {
  return activeAccount === null || entry.accountId === activeAccount;
}

function mine(
  known: SoloEntries,
  spaceId: string,
  account: string | null
): LocalSoloSpaceEntry | undefined {
  const entry = known.get(spaceId);
  return entry !== undefined && ownedBy(entry, account) ? entry : undefined;
}

function createPromotionWaiters(
  outcomeOf: (spaceId: string) => LocalSoloPromotionOutcome | null
) {
  const waiting = new Map<
    (outcome: LocalSoloPromotionOutcome) => void,
    string
  >();
  const settle = (): void => {
    for (const [resolve, spaceId] of waiting) {
      const outcome = outcomeOf(spaceId);
      if (outcome === null) continue;
      waiting.delete(resolve);
      resolve(outcome);
    }
  };
  return {
    settle,
    wait: (spaceId: string): Promise<LocalSoloPromotionOutcome> =>
      new Promise((resolve) => {
        waiting.set(resolve, spaceId);
        settle();
      }),
  };
}

async function promoteSoloEntry(
  id: string,
  title: string | null,
  deps: PromoteSoloSpaceDeps
): Promise<void> {
  deps.onPromoting?.();
  if (!deps.confirmStart || !deps.admissions?.get(id)) {
    const { promoteLocalSoloEntry } = await SOLO_SPACE_ACTIONS.load();
    await promoteLocalSoloEntry(id, title, deps);
  }
  const mutationId = deps.admissions?.get(id);
  if (!mutationId || !deps.confirmStart) return;
  const outcome = await deps.confirmStart(mutationId);
  if (outcome === 'pending') throw new Error('Space is waiting to sync');
  if (outcome === 'rejected') {
    deps.admissions?.forget(id);
    throw new Error('Sharing the space was refused');
  }
}

function reportDeviceOnlyTopics(
  update: AppSyncEnginePool['setDeviceOnlyTopics']
) {
  let active = true;
  onCleanup(() => {
    active = false;
    update?.(new Map());
  });
  return (entries: SoloEntries) => {
    if (!active || !update) return;
    const topics = new Map<string, string>();
    for (const [id, entry] of entries)
      topics.set(roomTopic(id), entry.accountId);
    update(topics);
  };
}

export function createLocalSoloSpaces(
  kv: Kv | null,
  accountId: Accessor<string | null>,
  setDeviceOnlyTopics?: AppSyncEnginePool['setDeviceOnlyTopics']
): LocalSoloSpaces {
  const [entries, setEntries] = createSignal<SoloEntries>(new Map());
  const [ready, setReady] = createSignal(kv === null);
  const reportTopics = reportDeviceOnlyTopics(setDeviceOnlyTopics);
  let latest: SoloEntries = new Map();
  const shown = (spaceId: string) => mine(entries(), spaceId, accountId());
  const waiters = createPromotionWaiters((spaceId) => {
    const entry = mine(latest, spaceId, untrack(accountId));
    if (entry === undefined) return 'promoted';
    return entry.stopped === true ? 'removed' : null;
  });
  const list = openSoloSpaceList({
    kv,
    isMine: (entry) => ownedBy(entry, untrack(accountId)),
    hear: (next) => {
      latest = next;
      reportTopics(next);
      setEntries(next);
      waiters.settle();
    },
  });
  onCleanup(list.close);
  const hydration = list
    .read()
    .catch(() => undefined)
    .then(() => {
      setReady(true);
    });
  const save: SoloSpaceList['save'] = async (id, change) => {
    await hydration;
    await list.save(id, change);
  };
  return {
    ready,
    whenReady: () => hydration,
    isLocal: (id) => shown(id) !== undefined,
    isActiveLocal: (id) => {
      const entry = shown(id);
      return entry !== undefined && entry.stopped !== true;
    },
    isSharing: (id) => shown(id)?.sharing === true,
    register: (id, ownerAccountId) =>
      save(id, () => ({ accountId: ownerAccountId, title: null })),
    setTitle: (id, title) => save(id, marked({ title })),
    markStopped: (id) => save(id, marked({ stopped: true })),
    whileKept: list.whileKept,
    waitUntilPromoted: async (id) => {
      await hydration;
      return waiters.wait(id);
    },
    promote: (id, deps) =>
      list.share(id, (title) => promoteSoloEntry(id, title, deps)),
  };
}

const LocalSoloSpacesContext = createContext<LocalSoloSpaces | null>(null);

export function LocalSoloSpacesProvider(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const kv = useKvOptional() ?? null;
  const accountId = useMyAccountId();
  const pool = useOptionalClientEnv() && useSyncEnginePool();
  const store = createLocalSoloSpaces(kv, accountId, pool?.setDeviceOnlyTopics);
  return (
    <LocalSoloSpacesContext value={store}>
      {props.children}
    </LocalSoloSpacesContext>
  );
}

export function useOptionalLocalSoloSpaces(): LocalSoloSpaces | null {
  return useContext(LocalSoloSpacesContext);
}

export function usePromoteSoloSpace(
  confirmStart?: PromoteSoloSpaceDeps['confirmStart']
): (spaceId: string, reason: string) => Promise<void> {
  const soloSpaces = useOptionalLocalSoloSpaces();
  const env = useOptionalClientEnv();
  const mutationClient = useMutationClient();
  const admissions = useSpaceAdmissionsInFlight();
  const invite = useHostingInvite();
  return async (spaceId: string, reason: string): Promise<void> => {
    if (soloSpaces === null) return;
    await soloSpaces.promote(spaceId, {
      mutationClient,
      admissions,
      confirmStart,
      onPromoting: () => env?.serverDemand?.need(reason),
      onLimited: (decision) => {
        if (decision !== null) invite.offer(decision);
      },
    });
  };
}
