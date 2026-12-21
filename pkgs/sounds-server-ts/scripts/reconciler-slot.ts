// @io-wall-ok filesystem
import { existsSync } from 'node:fs';
import path from 'node:path';
import {
  presetRecipeKey,
  type SoundThemeId,
} from '@pkgs/sounds-shared-ts/sound-presets';
import {
  audioQualityViolations,
  type measureAudioFile,
  type processAudioMaster,
  sha256File,
  sha256Text,
} from './audio-process';
import type { SoundCatalogEntry } from './catalog-schema';
import { type LocalLibraryAsset, matchLocalAsset } from './local-library';
import { type LockedSoundSlot, provenanceViolations } from './lockfile';
import {
  promoteStagedFile,
  removeIfExists,
  verifyFileHash,
} from './reconciler-fs';
import { tryRemoteAcquire } from './reconciler-remote';
import type { SfxMintCandidate, SfxMintProvider } from './sfxmint-adapter';

export type ReconcileMode = 'plan' | 'warm' | 'check';

export type ReconcileScope = {
  readonly cue?: string;
  readonly theme?: SoundThemeId;
  readonly game?: string;
  readonly replace?: { readonly cue: string; readonly slot: number };
  readonly downloadBudget?: number;
  readonly offline?: boolean;
};

export type ReconcileIssue = {
  readonly code: string;
  readonly path: string;
  readonly cue?: string;
  readonly slot?: number;
  readonly outcome: 'error' | 'warning' | 'planned' | 'applied' | 'reused';
  readonly reason: string;
  readonly next: string;
};

export type ReconcilerDeps = {
  readonly rootDir: string;
  readonly sfxMint?: SfxMintProvider;
  readonly apiKey?: string;
  readonly processMaster?: typeof processAudioMaster;
  readonly measureAudio?: typeof measureAudioFile;
  readonly localLibrary?: readonly LocalLibraryAsset[];
  readonly trackedPaths?: ReadonlySet<string>;
  readonly checkGitTracked?: boolean;
};

type MutableCounters = {
  reused: number;
  localMatches: number;
  reprocessed: number;
  remoteDownloads: number;
  unresolvedSlots: number;
  providerRequests: number;
  remainingBudget: number;
  readonly remoteSearchCues: Set<string>;
};

export type SlotWorkContext = {
  readonly mode: ReconcileMode;
  readonly scope: ReconcileScope;
  readonly deps: ReconcilerDeps;
  readonly library: readonly LocalLibraryAsset[];
  readonly searchCache: Map<string, readonly SfxMintCandidate[]>;
  readonly issues: ReconcileIssue[];
  readonly counters: MutableCounters;
  readonly processMaster: typeof processAudioMaster;
  readonly measureAudio: typeof measureAudioFile;
};

export type SlotSourceMeta = Pick<
  LockedSoundSlot,
  | 'provider'
  | 'providerId'
  | 'sourcePageUrl'
  | 'creator'
  | 'license'
  | 'licenseUrl'
  | 'licenseEvidence'
  | 'sourcePath'
  | 'sourceSha256'
>;

function finalRelativePath(id: string, slot: number): string {
  const safeId = id.replace(/[^a-z0-9-]/g, '-');
  return `assets/${safeId}/${String(slot)}.mp3`;
}

export function slotTargetedForReplace(
  scope: ReconcileScope,
  cue: string,
  slot: number
): boolean {
  return scope.replace?.cue === cue && scope.replace.slot === slot;
}

type SlotInspection =
  | { readonly state: 'valid' }
  | { readonly state: 'reprocess'; readonly reason: string }
  | {
      readonly state: 'corrupt';
      readonly code: string;
      readonly reason: string;
    };

async function inspectSourceIntegrity(
  ctx: SlotWorkContext,
  locked: LockedSoundSlot
): Promise<SlotInspection | null> {
  const provErrors = provenanceViolations(locked);
  if (provErrors.length > 0) {
    return {
      state: 'corrupt',
      code: 'PROVENANCE_VIOLATION',
      reason: provErrors.join(' '),
    };
  }
  if (!existsSync(path.join(ctx.deps.rootDir, locked.licenseEvidence))) {
    return {
      state: 'corrupt',
      code: 'MISSING_LICENSE_EVIDENCE',
      reason: `License evidence file "${locked.licenseEvidence}" is missing.`,
    };
  }
  const sourceStatus = await verifyFileHash(
    ctx.deps.rootDir,
    locked.sourcePath,
    locked.sourceSha256
  );
  if (sourceStatus !== 'ok') {
    return {
      state: 'corrupt',
      code: sourceStatus === 'missing' ? 'MISSING_SOURCE' : 'CORRUPT_SOURCE',
      reason: `Locked source "${locked.sourcePath}" is ${sourceStatus}. Restore identical bytes from Git or run --replace.`,
    };
  }
  return null;
}

async function inspectLockedSlot(
  ctx: SlotWorkContext,
  entry: SoundCatalogEntry,
  locked: LockedSoundSlot
): Promise<SlotInspection> {
  const sourceProblem = await inspectSourceIntegrity(ctx, locked);
  if (sourceProblem !== null) return sourceProblem;
  const expectedRecipe = presetRecipeKey(entry.preset);
  const expectedFinal = finalRelativePath(entry.id, locked.slot);
  if (
    locked.recipeKey !== expectedRecipe ||
    locked.finalPath !== expectedFinal
  ) {
    return {
      state: 'reprocess',
      reason: 'Preset edit recipe or target asset path changed.',
    };
  }
  const finalStatus = await verifyFileHash(
    ctx.deps.rootDir,
    locked.finalPath,
    locked.finalSha256
  );
  if (finalStatus !== 'ok') {
    return {
      state: 'reprocess',
      reason: `Processed asset "${locked.finalPath}" is ${finalStatus}.`,
    };
  }
  const qualityErrors = audioQualityViolations(locked, entry.preset);
  if (qualityErrors.length > 0) {
    return { state: 'reprocess', reason: qualityErrors.join(' ') };
  }
  return { state: 'valid' };
}

async function rebuildFromSource(
  ctx: SlotWorkContext,
  entry: SoundCatalogEntry,
  slot: number,
  meta: SlotSourceMeta
): Promise<LockedSoundSlot | null> {
  const finalRel = finalRelativePath(entry.id, slot);
  const inputAbs = path.join(ctx.deps.rootDir, meta.sourcePath);
  const outputAbs = path.join(ctx.deps.rootDir, finalRel);
  const directShip = meta.sourcePath === finalRel;
  const stagedAbs = `${outputAbs}.stage.mp3`;
  const result = directShip
    ? {
        measured: await ctx.measureAudio(inputAbs),
        sha256: await sha256File(inputAbs),
      }
    : await ctx.processMaster({
        inputPath: inputAbs,
        outputPath: stagedAbs,
        presetName: entry.preset,
      });
  const qualityErrors = audioQualityViolations(result.measured, entry.preset);
  if (qualityErrors.length > 0) {
    if (!directShip) await removeIfExists(stagedAbs);
    ctx.issues.push({
      code: 'AUDIO_QUALITY_FAILED',
      path: finalRel,
      cue: entry.id,
      slot,
      outcome: 'error',
      reason: qualityErrors.join(' '),
      next: `bun run sounds:warm -- --replace ${entry.id}/${String(slot)}`,
    });
    return null;
  }
  if (!directShip) await promoteStagedFile(stagedAbs, outputAbs);
  return {
    slot,
    provider: meta.provider,
    providerId: meta.providerId,
    sourcePageUrl: meta.sourcePageUrl,
    creator: meta.creator,
    license: meta.license,
    licenseUrl: meta.licenseUrl,
    licenseEvidence: meta.licenseEvidence,
    sourcePath: meta.sourcePath,
    sourceSha256: await sha256File(inputAbs),
    recipeKey: presetRecipeKey(entry.preset),
    finalPath: finalRel,
    finalSha256: result.sha256,
    durationMs: result.measured.durationMs,
    peakDecibels: result.measured.peakDecibels,
    loudnessDecibels: result.measured.loudnessDecibels,
    onsetMs: result.measured.onsetMs,
    tailFloorDecibels: result.measured.tailFloorDecibels,
    descriptionHash: sha256Text(entry.description),
  };
}

async function reprocessExistingSlot(
  ctx: SlotWorkContext,
  entry: SoundCatalogEntry,
  existingSlot: LockedSoundSlot,
  excluded: { readonly providers: Set<string>; readonly sha256s: Set<string> }
): Promise<LockedSoundSlot> {
  const rebuilt = await rebuildFromSource(
    ctx,
    entry,
    existingSlot.slot,
    existingSlot
  );
  if (rebuilt === null) return existingSlot;
  ctx.counters.reprocessed += 1;
  ctx.issues.push({
    code: 'REPROCESSED_LOCAL',
    path: rebuilt.finalPath,
    cue: entry.id,
    slot: existingSlot.slot,
    outcome: 'applied',
    reason: `Rebuilt "${rebuilt.finalPath}" locally from locked source master.`,
    next: 'Run bun run sounds:check to verify.',
  });
  excluded.providers.add(rebuilt.providerId);
  excluded.sha256s.add(rebuilt.sourceSha256);
  return rebuilt;
}

async function handleExistingSlot(
  ctx: SlotWorkContext,
  entry: SoundCatalogEntry,
  existingSlot: LockedSoundSlot,
  excluded: { readonly providers: Set<string>; readonly sha256s: Set<string> }
): Promise<LockedSoundSlot> {
  const check = await inspectLockedSlot(ctx, entry, existingSlot);
  if (check.state === 'valid') {
    ctx.counters.reused += 1;
    if (existingSlot.descriptionHash !== sha256Text(entry.description)) {
      ctx.issues.push({
        code: 'DESCRIPTION_CHANGED',
        path: 'pkgs/sounds-shared-ts/sounds.yaml',
        cue: entry.id,
        slot: existingSlot.slot,
        outcome: 'warning',
        reason: `Description changed for "${entry.id}" slot ${String(existingSlot.slot)}; existing approved take preserved.`,
        next: `Audition and run bun run sounds:warm -- --replace ${entry.id}/${String(existingSlot.slot)} if you want a new take.`,
      });
    }
    excluded.providers.add(existingSlot.providerId);
    excluded.sha256s.add(existingSlot.sourceSha256);
    return existingSlot;
  }
  if (check.state === 'corrupt') {
    ctx.counters.unresolvedSlots += 1;
    ctx.issues.push({
      code: check.code,
      path: existingSlot.sourcePath,
      cue: entry.id,
      slot: existingSlot.slot,
      outcome: 'error',
      reason: check.reason,
      next: `Restore "${existingSlot.sourcePath}" from Git or run bun run sounds:warm -- --replace ${entry.id}/${String(existingSlot.slot)}`,
    });
    return existingSlot;
  }
  if (ctx.mode !== 'warm') {
    ctx.counters.reprocessed += 1;
    ctx.issues.push({
      code: 'STALE_PROCESSED_ASSET',
      path: existingSlot.finalPath,
      cue: entry.id,
      slot: existingSlot.slot,
      outcome: ctx.mode === 'check' ? 'error' : 'planned',
      reason: check.reason,
      next: `bun run sounds:warm -- --cue ${entry.id}`,
    });
    excluded.providers.add(existingSlot.providerId);
    excluded.sha256s.add(existingSlot.sourceSha256);
    return existingSlot;
  }
  return reprocessExistingSlot(ctx, entry, existingSlot, excluded);
}

async function handleLocalMatch(
  ctx: SlotWorkContext,
  entry: SoundCatalogEntry,
  slot: number,
  localMatch: LocalLibraryAsset
): Promise<LockedSoundSlot | null> {
  if (ctx.mode !== 'warm') {
    ctx.counters.localMatches += 1;
    ctx.issues.push({
      code: 'UNRESOLVED_VARIANT',
      path: 'pkgs/sounds-shared-ts/sounds.yaml',
      cue: entry.id,
      slot,
      outcome: ctx.mode === 'check' ? 'error' : 'planned',
      reason: `Slot ${String(slot)} of "${entry.id}" matches approved local asset "${localMatch.providerId}".`,
      next: `bun run sounds:warm -- --cue ${entry.id}`,
    });
    return null;
  }
  const built = await rebuildFromSource(ctx, entry, slot, localMatch);
  if (built === null) return null;
  ctx.counters.localMatches += 1;
  ctx.issues.push({
    code: 'MATCHED_LOCAL',
    path: built.finalPath,
    cue: entry.id,
    slot,
    outcome: 'applied',
    reason: `Bound "${entry.id}" slot ${String(slot)} to approved local asset "${localMatch.providerId}".`,
    next: 'Run bun run sounds:check to verify.',
  });
  return built;
}

function recordExcluded(
  excluded: { readonly providers: Set<string>; readonly sha256s: Set<string> },
  providerId: string,
  sourceSha256: string
): void {
  excluded.providers.add(providerId);
  excluded.sha256s.add(sourceSha256);
}

function recordUnresolvedWithoutRemote(
  ctx: SlotWorkContext,
  entry: SoundCatalogEntry,
  slot: number
): void {
  ctx.counters.unresolvedSlots += 1;
  if (ctx.mode !== 'warm') ctx.counters.remoteSearchCues.add(entry.id);
  const reason =
    ctx.mode !== 'warm'
      ? `The catalog requests ${String(entry.variants)} take(s) for "${entry.id}" and slot ${String(slot)} is not locked.`
      : `Slot ${String(slot)} of "${entry.id}" is outside the requested warm scope.`;
  ctx.issues.push({
    code: 'UNRESOLVED_VARIANT',
    path: 'pkgs/sounds-shared-ts/sounds.yaml',
    cue: entry.id,
    slot,
    outcome: ctx.mode === 'plan' ? 'planned' : 'error',
    reason,
    next: `bun run sounds:warm -- --cue ${entry.id}`,
  });
}

async function acquireNewSlot(
  ctx: SlotWorkContext,
  args: {
    readonly entry: SoundCatalogEntry;
    readonly slot: number;
    readonly existingSlot: LockedSoundSlot | undefined;
    readonly excluded: {
      readonly providers: Set<string>;
      readonly sha256s: Set<string>;
    };
    readonly allowRemote: boolean;
  }
): Promise<LockedSoundSlot | null> {
  const { entry, slot, existingSlot, excluded, allowRemote } = args;
  const localMatch = matchLocalAsset({
    entry,
    library: ctx.library,
    excludedProviderIds: excluded.providers,
    excludedSha256s: excluded.sha256s,
  });
  if (localMatch !== null) {
    const built = await handleLocalMatch(ctx, entry, slot, localMatch);
    recordExcluded(excluded, localMatch.providerId, localMatch.sourceSha256);
    return built ?? existingSlot ?? null;
  }
  if (ctx.mode !== 'warm' || !allowRemote) {
    recordUnresolvedWithoutRemote(ctx, entry, slot);
    return existingSlot ?? null;
  }
  const acquired = await tryRemoteAcquire({
    ctx,
    entry,
    slot,
    excluded,
    rebuildFromSource,
  });
  if (acquired !== null) {
    recordExcluded(excluded, acquired.providerId, acquired.sourceSha256);
    return acquired;
  }
  return existingSlot ?? null;
}

export function resolveSlot(
  ctx: SlotWorkContext,
  args: {
    readonly entry: SoundCatalogEntry;
    readonly slot: number;
    readonly existingSlot: LockedSoundSlot | undefined;
    readonly excluded: {
      readonly providers: Set<string>;
      readonly sha256s: Set<string>;
    };
    readonly allowRemote: boolean;
  }
): Promise<LockedSoundSlot | null> {
  return new Promise<LockedSoundSlot | null>((resolve) => {
    const { entry, slot, existingSlot, excluded } = args;
    const replacing = slotTargetedForReplace(ctx.scope, entry.id, slot);
    if (existingSlot !== undefined && !replacing) {
      resolve(handleExistingSlot(ctx, entry, existingSlot, excluded));
      return;
    }
    if (replacing && existingSlot !== undefined) {
      recordExcluded(
        excluded,
        existingSlot.providerId,
        existingSlot.sourceSha256
      );
    }
    resolve(acquireNewSlot(ctx, args));
  });
}
