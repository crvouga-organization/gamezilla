// @io-wall-ok filesystem
import { existsSync } from 'node:fs';
import path from 'node:path';
import { SOUND_PRESETS } from '@platform/sounds-shared/sound-presets';
import type { SoundCatalogEntry } from './catalog-schema';
import { CC0_LICENSE_URL, type LockedSoundSlot } from './lockfile';
import {
  removeIfExists,
  writeBytesAtomic,
  writeIfChanged,
} from './reconciler-fs';
import type { SlotSourceMeta, SlotWorkContext } from './reconciler-slot';
import type { SfxMintCandidate, SfxMintProvider } from './sfxmint-adapter';

type RebuildFn = (
  ctx: SlotWorkContext,
  entry: SoundCatalogEntry,
  slot: number,
  meta: SlotSourceMeta
) => Promise<LockedSoundSlot | null>;

function recordUnresolved(
  ctx: SlotWorkContext,
  args: {
    readonly code: string;
    readonly cue: string;
    readonly slot: number;
    readonly reason: string;
    readonly next: string;
  }
): null {
  ctx.counters.unresolvedSlots += 1;
  ctx.issues.push({
    code: args.code,
    path: 'platform/sounds/sounds-shared/sounds.yaml',
    cue: args.cue,
    slot: args.slot,
    outcome: 'error',
    reason: args.reason,
    next: args.next,
  });
  return null;
}

async function fetchRemoteCandidates(
  ctx: SlotWorkContext,
  entry: SoundCatalogEntry,
  slot: number,
  provider: SfxMintProvider
): Promise<readonly SfxMintCandidate[] | null> {
  const cached = ctx.searchCache.get(entry.id);
  if (cached !== undefined) return cached;
  ctx.counters.providerRequests += 1;
  try {
    const searchRes = await provider.search({
      query: entry.description,
      maxDurationMs: SOUND_PRESETS[entry.preset].edit.maxDurationMs,
      limit: Math.max(8, entry.variants * 3),
    });
    if (!searchRes.ok) {
      return recordUnresolved(ctx, {
        code: searchRes.code,
        cue: entry.id,
        slot,
        reason: searchRes.reason,
        next: `Retry later with bun run sounds:warm -- --cue ${entry.id}`,
      });
    }
    ctx.searchCache.set(entry.id, searchRes.candidates);
    return searchRes.candidates;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return recordUnresolved(ctx, {
      code: 'PROVIDER_INTERRUPTED',
      cue: entry.id,
      slot,
      reason: `SFXMint search interrupted: ${message}`,
      next: `Resume with bun run sounds:warm -- --cue ${entry.id}`,
    });
  }
}

async function writeSfxMintEvidence(rootDir: string): Promise<string> {
  const evidenceRel = 'licenses/sfxmint-cc0.json';
  const evidenceAbs = path.join(rootDir, evidenceRel);
  if (!existsSync(evidenceAbs)) {
    const content = JSON.stringify(
      {
        provider: 'sfxmint',
        license: 'CC0-1.0',
        licenseUrl: CC0_LICENSE_URL,
        policyUrl: 'https://sfxmint.com/license',
        scope:
          'SFXMint public CC0 library assets under https://sfxmint.com/sounds/ only; private AI generations excluded.',
      },
      null,
      2
    );
    await writeIfChanged(evidenceAbs, `${content}\n`);
  }
  return evidenceRel;
}

async function downloadChosenCandidate(args: {
  readonly ctx: SlotWorkContext;
  readonly entry: SoundCatalogEntry;
  readonly slot: number;
  readonly provider: SfxMintProvider;
  readonly chosen: SfxMintCandidate;
}): Promise<{
  readonly bytes: Uint8Array;
  readonly sha256: string;
  readonly extension: '.wav';
} | null> {
  const { ctx, entry, slot, provider, chosen } = args;
  if (ctx.counters.remainingBudget <= 0) {
    return recordUnresolved(ctx, {
      code: 'BUDGET_EXHAUSTED',
      cue: entry.id,
      slot,
      reason: `Remote download budget exhausted before downloading "${chosen.slug}".`,
      next: `Increase --budget and resume with bun run sounds:warm -- --cue ${entry.id}`,
    });
  }
  ctx.counters.remainingBudget -= 1;
  ctx.counters.providerRequests += 1;
  try {
    const dl = await provider.download(chosen, ctx.deps.apiKey);
    if (!dl.ok) {
      return recordUnresolved(ctx, {
        code: dl.code,
        cue: entry.id,
        slot,
        reason: dl.reason,
        next:
          dl.code === 'MISSING_CREDENTIALS'
            ? `Set SFXMINT_API_KEY and run bun run sounds:warm -- --cue ${entry.id}`
            : `Run bun run sounds:warm -- --cue ${entry.id}`,
      });
    }
    return dl;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return recordUnresolved(ctx, {
      code: 'PROVIDER_INTERRUPTED',
      cue: entry.id,
      slot,
      reason: `SFXMint download interrupted: ${message}`,
      next: `Resume with bun run sounds:warm -- --cue ${entry.id}`,
    });
  }
}

async function commitDownloadedSlot(args: {
  readonly ctx: SlotWorkContext;
  readonly entry: SoundCatalogEntry;
  readonly slot: number;
  readonly chosen: SfxMintCandidate;
  readonly dl: {
    readonly bytes: Uint8Array;
    readonly sha256: string;
    readonly extension: '.wav';
  };
  readonly rebuildFromSource: RebuildFn;
}): Promise<LockedSoundSlot | null> {
  const { ctx, entry, slot, chosen, dl, rebuildFromSource } = args;
  const sourceRel = `sources/sfxmint/${chosen.slug}${dl.extension}`;
  const sourceAbs = path.join(ctx.deps.rootDir, sourceRel);
  const sourceExisted = existsSync(sourceAbs);
  await writeBytesAtomic(sourceAbs, dl.bytes);
  const evidenceRel = await writeSfxMintEvidence(ctx.deps.rootDir);
  const built = await rebuildFromSource(ctx, entry, slot, {
    provider: 'sfxmint',
    providerId: `sfxmint:${chosen.slug}`,
    sourcePageUrl: chosen.pageUrl,
    creator: 'SFXMint',
    license: 'CC0-1.0',
    licenseUrl: CC0_LICENSE_URL,
    licenseEvidence: evidenceRel,
    sourcePath: sourceRel,
    sourceSha256: dl.sha256,
  });
  if (built === null) {
    if (!sourceExisted) await removeIfExists(sourceAbs);
    ctx.counters.unresolvedSlots += 1;
    return null;
  }
  ctx.counters.remoteDownloads += 1;
  ctx.issues.push({
    code: 'DOWNLOADED_REMOTE',
    path: built.finalPath,
    cue: entry.id,
    slot,
    outcome: 'applied',
    reason: `Downloaded CC0-1.0 master "${chosen.slug}" from SFXMint public library.`,
    next: 'Run bun run sounds:check to verify.',
  });
  return built;
}

export async function tryRemoteAcquire(args: {
  readonly ctx: SlotWorkContext;
  readonly entry: SoundCatalogEntry;
  readonly slot: number;
  readonly excluded: {
    readonly providers: ReadonlySet<string>;
    readonly sha256s: ReadonlySet<string>;
  };
  readonly rebuildFromSource: RebuildFn;
}): Promise<LockedSoundSlot | null> {
  const { ctx, entry, slot, excluded, rebuildFromSource } = args;
  const provider = ctx.deps.sfxMint;
  if (ctx.scope.offline === true || provider === undefined) {
    return recordUnresolved(ctx, {
      code: 'UNRESOLVED_VARIANT',
      cue: entry.id,
      slot,
      reason: `No approved local CC0 match for ${entry.id}/${String(slot)} and remote acquisition is disabled.`,
      next: `bun run sounds:warm -- --cue ${entry.id}`,
    });
  }
  const candidates = await fetchRemoteCandidates(ctx, entry, slot, provider);
  if (candidates === null) return null;
  const chosen = candidates.find(
    (c) =>
      !excluded.providers.has(`sfxmint:${c.slug}`) &&
      !excluded.sha256s.has(c.wavSha256)
  );
  if (chosen === undefined) {
    return recordUnresolved(ctx, {
      code: 'NO_SUITABLE_MATCH',
      cue: entry.id,
      slot,
      reason: `SFXMint public CC0 library returned no distinct eligible match for "${entry.id}" slot ${String(slot)}.`,
      next: `Refine sounds.${entry.id}.description or add a CC0-1.0 master, then run bun run sounds:warm -- --cue ${entry.id}`,
    });
  }
  const dl = await downloadChosenCandidate({
    ctx,
    entry,
    slot,
    provider,
    chosen,
  });
  if (dl === null) return null;
  return commitDownloadedSlot({
    ctx,
    entry,
    slot,
    chosen,
    dl,
    rebuildFromSource,
  });
}
