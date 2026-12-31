import { deferredModule } from '@platform/async-client/deferred-component';
import { asKeyword, type Keyword } from '@platform/keyword-shared/keyword';
import { useKvOptional } from '@platform/kv-client/solid';
import type { Kv } from '@platform/kv-shared/interface';
import type { Decision } from '@platform/policy-shared/decision';
import type { MutationClient } from '@platform/sync-engine-client/create-mutation-client';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { useOptionalClientEnv } from '@product/app-env-client/client-env-context';
import { useHostingInvite } from '@product/app-module-client/hosting-invite-slot';
import { useMyAccountId } from '@product/auth-client/use-current-user';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createContext,
  createSignal,
  useContext,
} from 'solid-js';
import {
  type SpaceAdmissionsInFlight,
  useSpaceAdmissionsInFlight,
} from './space-admissions-in-flight';

const SOLO_SPACES_KEY = asKeyword('spaces.local-solo/v1');

const SOLO_SPACE_ACTIONS = deferredModule(
  () => import('./local-solo-space-actions')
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
  readonly onLimited?: ((decision: Decision | null) => void) | undefined;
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

export type SoloWaiterMap = Map<
  string,
  Set<(outcome: LocalSoloPromotionOutcome) => void>
>;

export type SoloSpacesState = {
  readonly kv: Kv | null;
  readonly storageKey: Keyword;
  readonly accountId: Accessor<string | null>;
  readonly waiters: SoloWaiterMap;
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

function startHydration(state: SoloSpacesState): Promise<void> {
  if (state.kv === null) return Promise.resolve();
  return state.kv
    .get(SOLO_SPACES_KEY)
    .then(async (raw) => {
      if (raw !== null) {
        const { parseLocalSoloEntries } = await SOLO_SPACE_ACTIONS.load();
        const merged = new Map(parseLocalSoloEntries(raw));
        for (const [id, entry] of state.currentEntries) {
          merged.set(id, entry);
        }
        state.currentEntries = merged;
        state.setEntries(new Map(merged));
      }
      state.setReady(true);
    })
    .catch(() => {
      state.setReady(true);
    });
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
    storageKey: SOLO_SPACES_KEY,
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
    register: (spaceId, ownerAccountId) =>
      SOLO_SPACE_ACTIONS.load().then((m) =>
        m.soloSpaceActions.register(state, spaceId, ownerAccountId)
      ),
    setTitle: (spaceId, title) =>
      SOLO_SPACE_ACTIONS.load().then((m) =>
        m.soloSpaceActions.setTitle(state, spaceId, title)
      ),
    markStopped: (spaceId) =>
      SOLO_SPACE_ACTIONS.load().then((m) =>
        m.soloSpaceActions.markStopped(state, spaceId)
      ),
    remove: (spaceId) =>
      SOLO_SPACE_ACTIONS.load().then((m) =>
        m.soloSpaceActions.remove(state, spaceId)
      ),
    waitUntilPromoted: (spaceId) =>
      SOLO_SPACE_ACTIONS.load().then((m) =>
        m.soloSpaceActions.waitUntilPromoted(state, spaceId)
      ),
    promote: (spaceId, _reason, deps) =>
      SOLO_SPACE_ACTIONS.load().then((m) =>
        m.soloSpaceActions.promote(state, spaceId, deps)
      ),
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
