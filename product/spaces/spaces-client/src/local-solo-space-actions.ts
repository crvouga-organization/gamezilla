import { deferredModule } from '@platform/async-client/deferred-component';
import { asKeyword } from '@platform/keyword-shared/keyword';
import type { Kv, KvRecord } from '@platform/kv-shared/interface';
import { type Decision, isDecision } from '@platform/policy-shared/decision';
import { keyValueRoomClientKeywords } from '@platform/room-client/keys';
import sql from '@platform/sql-shared/sql';
import type { MutationClient } from '@platform/sync-engine-client/create-mutation-client';
import type { SyncEngine } from '@platform/sync-engine-client/sync-engine-port';
import {
  resolveSpaceMemberId,
  spaceOpenSessionEntityId,
  spaceUserEntityId,
} from '@product/space-membership-shared/participation-ids';
import type {
  LocalSoloPromotionOutcome,
  LocalSoloSpaceEntry,
  LocalSoloSpaces,
  PromoteSoloSpaceDeps,
  SoloSpacesState,
  SoloWaiterMap,
} from './local-solo-spaces';
import type { SpaceAdmissionsInFlight } from './space-admissions-in-flight';
import { createSpaceRoomStorage } from './space-room-storage';
import type { StartSpaceResult } from './use-start-space';

const SOLO_SPACES_ATTR = asKeyword('spaces.local-solo/entries');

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

export function parseLocalSoloEntries(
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

function serializeLocalSoloEntries(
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

const START_SPACE_MUTATION = deferredModule(
  () => import('@product/spaces-shared/start-space-mutation')
);
const RENAME_SPACE_MUTATION = deferredModule(
  () => import('@product/spaces-shared/space-settings-mutations')
);

function decisionOf(meta: unknown): Decision | null {
  if (typeof meta !== 'object' || meta === null || !('decision' in meta)) {
    return null;
  }
  return isDecision(meta.decision) ? meta.decision : null;
}

export async function insertLocalSoloSpace(args: {
  readonly db: SyncEngine['db'];
  readonly spaceId: string;
  readonly accountId: string;
  readonly deviceId: string;
  readonly now: string;
}): Promise<void> {
  const actorMemberId = resolveSpaceMemberId(args.accountId);
  await args.db.transaction(async (tx) => {
    await tx.run(sql`
      INSERT INTO spaces (
        id, host_id, host_member_id, host_account_id, visibility, discoverable,
        created_at, updated_at, stopped_at, ended_at, hosting_limit_reached
      )
      VALUES (
        ${args.spaceId}, ${args.deviceId}, ${actorMemberId}, ${args.accountId},
        ${'public'}, ${false}, ${args.now}, ${args.now}, ${null}, ${null}, ${false}
      )
      ON CONFLICT (id) DO NOTHING
    `);
    await tx.run(sql`
      INSERT INTO spaces_users (
        id, space_id, user_id, created_at, updated_at, created_by_account_id,
        joined, participation_revision, deleted_at
      )
      VALUES (
        ${spaceUserEntityId(args.spaceId, actorMemberId)}, ${args.spaceId},
        ${actorMemberId}, ${args.now}, ${args.now}, ${args.accountId},
        ${true}, ${0}, ${null}
      )
      ON CONFLICT (id) DO UPDATE SET
        deleted_at = NULL,
        joined = ${true},
        created_at = excluded.created_at,
        updated_at = excluded.updated_at,
        created_by_account_id = excluded.created_by_account_id
    `);
    await tx.run(sql`
      INSERT INTO spaces_open_sessions (
        id, space_id, device_id, opened_at, join_announced,
        participation_revision, deleted_at
      )
      VALUES (
        ${spaceOpenSessionEntityId(args.deviceId, args.spaceId)}, ${args.spaceId},
        ${args.deviceId}, ${args.now}, ${true}, ${0}, ${null}
      )
      ON CONFLICT (id) DO UPDATE SET
        deleted_at = NULL,
        opened_at = excluded.opened_at,
        join_announced = ${true},
        participation_revision = ${0},
        space_id = excluded.space_id,
        device_id = excluded.device_id
    `);
  });
}

export async function executeStartSpace(args: {
  readonly spaceId: string;
  readonly localSoloAccountId: string | null;
  readonly localDevice: string;
  readonly now: string;
  readonly db: SyncEngine['db'];
  readonly localSoloSpaces: LocalSoloSpaces | null;
  readonly admissions: SpaceAdmissionsInFlight | null;
  readonly mutationClient: MutationClient;
  readonly onLimited: (decision: Decision) => void;
}): Promise<StartSpaceResult> {
  if (
    args.localSoloSpaces !== null &&
    args.localSoloAccountId !== null &&
    args.localDevice.length > 0
  ) {
    await args.localSoloSpaces.register(args.spaceId, args.localSoloAccountId);
    await insertLocalSoloSpace({
      db: args.db,
      spaceId: args.spaceId,
      accountId: args.localSoloAccountId,
      deviceId: args.localDevice,
      now: args.now,
    });
    args.admissions?.recordLocalStart(args.spaceId);
    return { kind: 'created', spaceId: args.spaceId };
  }
  const { startSpaceMutation } = await START_SPACE_MUTATION.load();
  const result = await args.mutationClient.mutate(startSpaceMutation, {
    spaceId: args.spaceId,
  });
  if (result.ok) {
    args.admissions?.recordStart(args.spaceId, result.mutationId);
    return { kind: 'created', spaceId: args.spaceId };
  }
  const decision = decisionOf(result.failures[0]?.meta);
  if (decision !== null && !decision.allowed) {
    args.onLimited(decision);
    return { kind: 'limited', decision };
  }
  throw new Error(result.failures[0]?.message);
}

async function clearLocalSoloRoomKv(
  kv: Kv,
  spaceId: string,
  viewingId: string | undefined
): Promise<void> {
  const storage = await createSpaceRoomStorage(kv, spaceId, viewingId);
  await storage.resetCommitted();
  const keys = keyValueRoomClientKeywords(spaceId, viewingId);
  await kv.zap(keys.queue);
  if (viewingId !== undefined) {
    const legacyKeys = keyValueRoomClientKeywords(spaceId);
    await kv.zap(legacyKeys.queue);
  }
}

export async function stopLocalSoloSpace(args: {
  readonly db: SyncEngine['db'];
  readonly kv: Kv | null;
  readonly spaceId: string;
  readonly localDevice: string;
  readonly viewingId: string | undefined;
  readonly now: string;
}): Promise<void> {
  await args.db.transaction(async (tx) => {
    await tx.run(sql`
      UPDATE spaces
      SET stopped_at = CASE WHEN ended_at IS NOT NULL THEN ended_at ELSE ${args.now} END,
          ended_at = CASE WHEN ended_at IS NOT NULL THEN ended_at ELSE ${args.now} END
      WHERE id = ${args.spaceId} AND stopped_at IS NULL
    `);
    if (args.localDevice.length > 0) {
      await tx.run(sql`
        UPDATE spaces_open_sessions
        SET deleted_at = ${args.now}
        WHERE space_id = ${args.spaceId}
          AND device_id = ${args.localDevice}
          AND deleted_at IS NULL
      `);
    }
  });
  if (args.kv !== null) {
    await clearLocalSoloRoomKv(args.kv, args.spaceId, args.viewingId);
  }
}

async function promoteLocalSoloEntry(
  spaceId: string,
  title: string | null,
  deps: PromoteSoloSpaceDeps
): Promise<void> {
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
  const savedTitle = title?.trim() ?? '';
  if (savedTitle.length > 0) {
    const { renameSpaceMutation } = await RENAME_SPACE_MUTATION.load();
    await deps.mutationClient
      .mutate(renameSpaceMutation, { spaceId, title: savedTitle })
      .catch(() => undefined);
  }
}

function isOwnedEntry(
  entry: LocalSoloSpaceEntry | undefined,
  activeAccount: string | null
): entry is LocalSoloSpaceEntry {
  return (
    entry !== undefined &&
    (activeAccount === null || entry.accountId === activeAccount)
  );
}

function settleWaiters(
  waiters: SoloWaiterMap,
  spaceId: string,
  outcome: LocalSoloPromotionOutcome
): void {
  const listeners = waiters.get(spaceId);
  if (listeners === undefined) return;
  waiters.delete(spaceId);
  for (const listener of listeners) listener(outcome);
}

async function commitSoloEntries(
  state: SoloSpacesState,
  next: Map<string, LocalSoloSpaceEntry>
): Promise<void> {
  state.currentEntries = next;
  state.setEntries(new Map(next));
  if (state.kv !== null) {
    await state.kv.put(state.storageKey, serializeLocalSoloEntries(next));
  }
}

async function updateSoloEntry(
  state: SoloSpacesState,
  spaceId: string,
  updater: (existing: LocalSoloSpaceEntry) => LocalSoloSpaceEntry
): Promise<void> {
  await state.hydration;
  const existing = state.currentEntries.get(spaceId);
  if (existing === undefined) return;
  const next = new Map(state.currentEntries);
  next.set(spaceId, updater(existing));
  await commitSoloEntries(state, next);
}

async function promoteSoloEntry(
  state: SoloSpacesState,
  spaceId: string,
  deps: PromoteSoloSpaceDeps
): Promise<void> {
  await state.hydration;
  const entry = state.currentEntries.get(spaceId);
  if (entry === undefined || entry.stopped === true) return;
  if (!isOwnedEntry(entry, state.accountId())) return;
  deps.onPromoting?.();
  await promoteLocalSoloEntry(spaceId, entry.title, deps);
  const next = new Map(state.currentEntries);
  next.delete(spaceId);
  await commitSoloEntries(state, next);
  settleWaiters(state.waiters, spaceId, 'promoted');
}

async function registerSoloEntry(
  state: SoloSpacesState,
  spaceId: string,
  ownerAccountId: string
): Promise<void> {
  await state.hydration;
  const next = new Map(state.currentEntries);
  next.set(spaceId, { accountId: ownerAccountId, title: null });
  await commitSoloEntries(state, next);
}

function setSoloEntryTitle(
  state: SoloSpacesState,
  spaceId: string,
  title: string | null
): Promise<void> {
  return updateSoloEntry(state, spaceId, (existing) => ({
    ...existing,
    title,
  }));
}

async function markSoloEntryStopped(
  state: SoloSpacesState,
  spaceId: string
): Promise<void> {
  await updateSoloEntry(state, spaceId, (existing) => ({
    ...existing,
    stopped: true,
  }));
  settleWaiters(state.waiters, spaceId, 'removed');
}

async function removeSoloEntry(
  state: SoloSpacesState,
  spaceId: string
): Promise<void> {
  await state.hydration;
  const next = new Map(state.currentEntries);
  next.delete(spaceId);
  await commitSoloEntries(state, next);
  settleWaiters(state.waiters, spaceId, 'removed');
}

async function waitForSoloPromotion(
  state: SoloSpacesState,
  spaceId: string
): Promise<LocalSoloPromotionOutcome> {
  await state.hydration;
  const entry = state.currentEntries.get(spaceId);
  if (!isOwnedEntry(entry, state.accountId())) return 'promoted';
  if (entry.stopped === true) return 'removed';
  return new Promise((resolve) => {
    const set =
      state.waiters.get(spaceId) ??
      new Set<(outcome: LocalSoloPromotionOutcome) => void>();
    set.add(resolve);
    state.waiters.set(spaceId, set);
  });
}

function promoteSoloOnce(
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

export const soloSpaceActions = {
  register: registerSoloEntry,
  setTitle: setSoloEntryTitle,
  markStopped: markSoloEntryStopped,
  remove: removeSoloEntry,
  waitUntilPromoted: waitForSoloPromotion,
  promote: promoteSoloOnce,
} as const;
