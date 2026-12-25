import path from 'node:path';
import { measureAudioFile, processAudioMaster } from './audio-process';
import {
  type SoundCatalog,
  type SoundCatalogEntry,
  validateCatalogYaml,
} from './catalog-schema';
import { parseLocalLibraryIndex } from './local-library';
import {
  emptyLockfile,
  type LockedSoundFamily,
  type LockedSoundSlot,
  parseLockfile,
  type SoundLockfile,
} from './lockfile';
import {
  collectOrphanAudioFiles,
  findUntrackedRequiredAssets,
  measureCommittedBytes,
  readOptionalText,
} from './reconciler-fs';
import { checkGeneratedFiles, persistWarmOutputs } from './reconciler-outputs';
import {
  type ReconcileIssue,
  type ReconcileMode,
  type ReconcilerDeps,
  type ReconcileScope,
  resolveSlot,
  type SlotWorkContext,
  slotTargetedForReplace,
} from './reconciler-slot';

export type { ReconcileMode, ReconcilerDeps, ReconcileScope };

type ReconcileSummary = {
  readonly requiredSlots: number;
  readonly sharedBindings: number;
  readonly reused: number;
  readonly localMatches: number;
  readonly reprocessed: number;
  readonly remoteDownloads: number;
  readonly unresolvedSlots: number;
  readonly maxRemoteSearches: number;
  readonly maxRemoteDownloads: number;
  readonly providerRequests: number;
  readonly committedBytes: number;
  readonly shippingBytes: number;
};

export type ReconcileResult = {
  readonly ok: boolean;
  readonly mode: ReconcileMode;
  readonly issues: readonly ReconcileIssue[];
  readonly summary: ReconcileSummary;
  readonly wroteFiles: readonly string[];
};

function emptySummary(): ReconcileSummary {
  return {
    requiredSlots: 0,
    sharedBindings: 0,
    reused: 0,
    localMatches: 0,
    reprocessed: 0,
    remoteDownloads: 0,
    unresolvedSlots: 0,
    maxRemoteSearches: 0,
    maxRemoteDownloads: 0,
    providerRequests: 0,
    committedBytes: 0,
    shippingBytes: 0,
  };
}

function failResult(
  mode: ReconcileMode,
  issues: readonly ReconcileIssue[]
): ReconcileResult {
  return {
    ok: false,
    mode,
    issues,
    summary: emptySummary(),
    wroteFiles: [],
  };
}

function countSharedBindings(catalog: SoundCatalog): number {
  const counts = new Map<string, number>();
  for (const target of catalog.events.values()) {
    if (target !== null) counts.set(target, (counts.get(target) ?? 0) + 1);
  }
  for (const overrides of catalog.themes.values()) {
    for (const target of overrides.values()) {
      if (target !== null) counts.set(target, (counts.get(target) ?? 0) + 1);
    }
  }
  let shared = 0;
  for (const count of counts.values()) {
    if (count > 1) shared += 1;
  }
  return shared;
}

function soundIdsForTheme(
  catalog: SoundCatalog,
  theme: NonNullable<ReconcileScope['theme']>
): ReadonlySet<string> {
  const overrides = catalog.themes.get(theme);
  const ids = new Set<string>();
  for (const [eventId, target] of catalog.events.entries()) {
    const resolved =
      overrides !== undefined && overrides.has(eventId)
        ? (overrides.get(eventId) ?? null)
        : target;
    if (resolved !== null) ids.add(resolved);
  }
  return ids;
}

function inScopeSoundIds(
  catalog: SoundCatalog,
  scope: ReconcileScope
): ReadonlySet<string> {
  const all = Object.keys(catalog.sounds);
  if (scope.replace !== undefined) return new Set([scope.replace.cue]);
  if (scope.cue !== undefined) return new Set([scope.cue]);
  if (scope.theme !== undefined) return soundIdsForTheme(catalog, scope.theme);
  if (scope.game !== undefined) {
    const token = scope.game.toLowerCase();
    return new Set(
      all.filter((id) => {
        const desc = catalog.sounds[id]?.description.toLowerCase() ?? '';
        return id.toLowerCase().includes(token) || desc.includes(token);
      })
    );
  }
  return new Set(all);
}

async function reconcileSingleFamily(args: {
  readonly ctx: SlotWorkContext;
  readonly entry: SoundCatalogEntry;
  readonly lockedFamily: LockedSoundFamily | undefined;
  readonly allowRemote: boolean;
}): Promise<LockedSoundFamily | null> {
  const { ctx, entry, lockedFamily, allowRemote } = args;
  const bySlot = new Map<number, LockedSoundSlot>();
  const excluded = {
    providers: new Set<string>(),
    sha256s: new Set<string>(),
  };
  for (const s of lockedFamily?.slots ?? []) {
    bySlot.set(s.slot, s);
    if (
      s.slot <= entry.variants &&
      !slotTargetedForReplace(ctx.scope, entry.id, s.slot)
    ) {
      excluded.providers.add(s.providerId);
      excluded.sha256s.add(s.sourceSha256);
    }
  }
  const resolvedSlots: LockedSoundSlot[] = [];
  for (let slot = 1; slot <= entry.variants; slot += 1) {
    const resolved = await resolveSlot(ctx, {
      entry,
      slot,
      existingSlot: bySlot.get(slot),
      excluded,
      allowRemote,
    });
    if (resolved !== null) resolvedSlots.push(resolved);
  }
  return resolvedSlots.length > 0
    ? { preset: entry.preset, slots: resolvedSlots }
    : null;
}

async function reconcileAllFamilies(
  ctx: SlotWorkContext,
  catalog: SoundCatalog,
  currentLock: SoundLockfile
): Promise<{
  readonly nextLock: SoundLockfile;
  readonly requiredSlots: number;
}> {
  const scopedIds = inScopeSoundIds(catalog, ctx.scope);
  const nextSounds: Record<string, LockedSoundFamily> = {};
  let requiredSlots = 0;
  for (const id of Object.keys(catalog.sounds).sort()) {
    const entry = catalog.sounds[id];
    if (entry === undefined) continue;
    requiredSlots += entry.variants;
    const family = await reconcileSingleFamily({
      ctx,
      entry,
      lockedFamily: currentLock.sounds[id],
      allowRemote: scopedIds.has(id),
    });
    if (family !== null) nextSounds[id] = family;
  }
  return { nextLock: { version: 1, sounds: nextSounds }, requiredSlots };
}

function sortIssues(
  issues: readonly ReconcileIssue[]
): readonly ReconcileIssue[] {
  return [...issues].sort((left, right) => {
    const lKey = `${left.cue ?? ''}:${String(left.slot ?? 0)}:${left.code}:${left.path}`;
    const rKey = `${right.cue ?? ''}:${String(right.slot ?? 0)}:${right.code}:${right.path}`;
    return lKey < rKey ? -1 : lKey > rKey ? 1 : 0;
  });
}

async function loadLockOrFail(
  rootDir: string,
  mode: ReconcileMode
): Promise<
  | { readonly ok: true; readonly lock: SoundLockfile }
  | { readonly ok: false; readonly failure: ReconcileResult }
> {
  const lockText = await readOptionalText(
    path.join(rootDir, 'sounds.lock.json')
  );
  const lock = lockText === null ? emptyLockfile() : parseLockfile(lockText);
  if (lock !== null) return { ok: true, lock };
  return {
    ok: false,
    failure: failResult(mode, [
      {
        code: 'INVALID_LOCKFILE',
        path: 'platform/sounds/sounds-shared/sounds.lock.json',
        outcome: 'error',
        reason: 'sounds.lock.json could not be parsed.',
        next: 'Restore sounds.lock.json from Git or run bun run sounds:warm.',
      },
    ]),
  };
}

async function loadCatalogAndLock(
  rootDir: string,
  mode: ReconcileMode
): Promise<
  | {
      readonly ok: true;
      readonly catalog: SoundCatalog;
      readonly lock: SoundLockfile;
    }
  | { readonly ok: false; readonly failure: ReconcileResult }
> {
  const yamlText = await readOptionalText(path.join(rootDir, 'sounds.yaml'));
  if (yamlText === null) {
    return {
      ok: false,
      failure: failResult(mode, [
        {
          code: 'MISSING_CATALOG',
          path: 'platform/sounds/sounds-shared/sounds.yaml',
          outcome: 'error',
          reason: 'Catalog file sounds.yaml does not exist.',
          next: 'Create platform/sounds/sounds-shared/sounds.yaml.',
        },
      ]),
    };
  }
  const validation = validateCatalogYaml(
    yamlText,
    'platform/sounds/sounds-shared/sounds.yaml'
  );
  if (!validation.ok) {
    return {
      ok: false,
      failure: failResult(
        mode,
        validation.diagnostics.map((d) => ({
          code: d.code,
          path: `${d.path}:${String(d.line)}:${String(d.column)}`,
          outcome: 'error',
          reason: d.reason,
          next: d.next,
        }))
      ),
    };
  }
  const lockResult = await loadLockOrFail(rootDir, mode);
  if (!lockResult.ok) return lockResult;
  return { ok: true, catalog: validation.catalog, lock: lockResult.lock };
}

async function buildWorkContext(args: {
  readonly mode: ReconcileMode;
  readonly scope: ReconcileScope;
  readonly deps: ReconcilerDeps;
}): Promise<SlotWorkContext> {
  const indexText = await readOptionalText(
    path.join(args.deps.rootDir, 'sources', 'index.json')
  );
  const library =
    args.deps.localLibrary ??
    (indexText === null ? [] : parseLocalLibraryIndex(indexText));
  return {
    mode: args.mode,
    scope: args.scope,
    deps: args.deps,
    library,
    searchCache: new Map(),
    issues: [],
    counters: {
      reused: 0,
      localMatches: 0,
      reprocessed: 0,
      remoteDownloads: 0,
      unresolvedSlots: 0,
      providerRequests: 0,
      remainingBudget: args.scope.downloadBudget ?? 20,
      remoteSearchCues: new Set(),
    },
    processMaster: args.deps.processMaster ?? processAudioMaster,
    measureAudio: args.deps.measureAudio ?? measureAudioFile,
  };
}

async function appendFilesystemChecks(
  ctx: SlotWorkContext,
  nextLock: SoundLockfile
): Promise<void> {
  const orphans = await collectOrphanAudioFiles(ctx.deps.rootDir, nextLock);
  for (const orphan of orphans) {
    ctx.issues.push({
      code: 'ORPHAN_AUDIO_FILE',
      path: `platform/sounds/sounds-shared/${orphan}`,
      outcome: ctx.mode === 'check' ? 'error' : 'warning',
      reason: `Audio file "${orphan}" is not referenced by sounds.lock.json.`,
      next: `Delete unused audio file "platform/sounds/sounds-shared/${orphan}" or bind it through sounds.yaml.`,
    });
  }
  const untracked = findUntrackedRequiredAssets({
    rootDir: ctx.deps.rootDir,
    lockfile: nextLock,
    ...(ctx.deps.trackedPaths === undefined
      ? {}
      : { trackedPaths: ctx.deps.trackedPaths }),
    ...(ctx.deps.checkGitTracked === undefined
      ? {}
      : { checkGitTracked: ctx.deps.checkGitTracked }),
  });
  for (const item of untracked) {
    ctx.issues.push({
      code: 'UNTRACKED_ASSET',
      path: `platform/sounds/sounds-shared/${item.relPath}`,
      outcome: ctx.mode === 'check' ? 'error' : 'warning',
      reason: item.reason,
      next: `Track "platform/sounds/sounds-shared/${item.relPath}" in Git with git add before packaging.`,
    });
  }
}

function areAllSlotsResolved(
  catalog: SoundCatalog,
  nextLock: SoundLockfile
): boolean {
  return Object.keys(catalog.sounds).every((id) => {
    const entry = catalog.sounds[id];
    const locked = nextLock.sounds[id];
    return (
      entry !== undefined &&
      locked !== undefined &&
      locked.slots.length === entry.variants
    );
  });
}

function buildReconcileSummary(args: {
  readonly catalog: SoundCatalog;
  readonly ctx: SlotWorkContext;
  readonly requiredSlots: number;
  readonly bytes: {
    readonly committedBytes: number;
    readonly shippingBytes: number;
  };
}): ReconcileSummary {
  const { counters } = args.ctx;
  return {
    requiredSlots: args.requiredSlots,
    sharedBindings: countSharedBindings(args.catalog),
    reused: counters.reused,
    localMatches: counters.localMatches,
    reprocessed: counters.reprocessed,
    remoteDownloads: counters.remoteDownloads,
    unresolvedSlots: counters.unresolvedSlots,
    maxRemoteSearches: counters.remoteSearchCues.size,
    maxRemoteDownloads: counters.unresolvedSlots,
    providerRequests: counters.providerRequests,
    committedBytes: args.bytes.committedBytes,
    shippingBytes: args.bytes.shippingBytes,
  };
}

export async function reconcileSounds(args: {
  readonly mode: ReconcileMode;
  readonly scope?: ReconcileScope;
  readonly deps: ReconcilerDeps;
}): Promise<ReconcileResult> {
  const loaded = await loadCatalogAndLock(args.deps.rootDir, args.mode);
  if (!loaded.ok) return loaded.failure;
  const ctx = await buildWorkContext({
    mode: args.mode,
    scope: args.scope ?? {},
    deps: args.deps,
  });
  const { nextLock, requiredSlots } = await reconcileAllFamilies(
    ctx,
    loaded.catalog,
    loaded.lock
  );
  await appendFilesystemChecks(ctx, nextLock);
  const canGenerate =
    areAllSlotsResolved(loaded.catalog, nextLock) &&
    ctx.counters.unresolvedSlots === 0;
  const wroteFiles =
    args.mode === 'warm'
      ? await persistWarmOutputs(
          args.deps.rootDir,
          loaded.catalog,
          nextLock,
          canGenerate
        )
      : [];
  if (args.mode === 'check' && canGenerate) {
    await checkGeneratedFiles(
      args.deps.rootDir,
      loaded.catalog,
      nextLock,
      ctx.issues
    );
  }
  const bytes = await measureCommittedBytes(args.deps.rootDir, nextLock);
  const sortedIssues = sortIssues(ctx.issues);
  return {
    ok: !sortedIssues.some((issue) => issue.outcome === 'error'),
    mode: args.mode,
    issues: sortedIssues,
    summary: buildReconcileSummary({
      catalog: loaded.catalog,
      ctx,
      requiredSlots,
      bytes,
    }),
    wroteFiles,
  };
}
