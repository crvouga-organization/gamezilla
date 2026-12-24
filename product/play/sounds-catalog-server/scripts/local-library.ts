import {
  isSoundPresetName,
  type SoundPresetName,
} from '@platform/sounds-shared/sound-presets';
import type { SoundCatalogEntry } from './catalog-schema';
import type { SoundLicenseId, SoundProviderId } from './lockfile';

export type LocalLibraryAsset = {
  readonly provider: SoundProviderId;
  readonly providerId: string;
  readonly sourcePath: string;
  readonly sourcePageUrl: string;
  readonly creator: string;
  readonly license: SoundLicenseId;
  readonly licenseUrl: string;
  readonly licenseEvidence: string;
  readonly tags: readonly string[];
  readonly presets: readonly SoundPresetName[];
  readonly durationMs: number;
  readonly sourceSha256: string;
  readonly soundHints?: readonly string[];
};

const STOP_WORDS: ReadonlySet<string> = new Set([
  'a',
  'an',
  'and',
  'as',
  'at',
  'by',
  'for',
  'from',
  'in',
  'into',
  'of',
  'on',
  'or',
  'the',
  'to',
  'with',
]);

const REQUIRED_STRING_FIELDS = [
  'providerId',
  'sourcePath',
  'sourcePageUrl',
  'creator',
  'licenseUrl',
  'licenseEvidence',
  'sourceSha256',
] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isProvider(value: unknown): value is SoundProviderId {
  return (
    value === 'kenney-cc0' ||
    value === 'sfxmint' ||
    value === 'project-original'
  );
}

function isLicense(value: unknown): value is SoundLicenseId {
  return value === 'CC0-1.0' || value === 'PROJECT-ORIGINAL';
}

function tokenize(text: string): ReadonlySet<string> {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter((word) => word.length >= 2 && !STOP_WORDS.has(word));
  return new Set(words);
}

function scoreAsset(
  entry: SoundCatalogEntry,
  asset: LocalLibraryAsset
): number {
  if (!asset.presets.includes(entry.preset)) return 0;
  if (asset.soundHints?.includes(entry.id)) return 1000;
  const queryTokens = tokenize(
    `${entry.id.replace(/\./g, ' ')} ${entry.description}`
  );
  const assetTokens = new Set(asset.tags.map((tag) => tag.toLowerCase()));
  let matches = 0;
  for (const token of queryTokens) {
    if (assetTokens.has(token)) matches += 1;
  }
  if (matches < 2) return 0;
  return (
    Math.round((matches / Math.max(1, queryTokens.size)) * 100) + matches * 5
  );
}

export function matchLocalAsset(args: {
  readonly entry: SoundCatalogEntry;
  readonly library: readonly LocalLibraryAsset[];
  readonly excludedProviderIds: ReadonlySet<string>;
  readonly excludedSha256s: ReadonlySet<string>;
}): LocalLibraryAsset | null {
  const scored: Array<{
    readonly asset: LocalLibraryAsset;
    readonly score: number;
  }> = [];
  for (const asset of args.library) {
    if (args.excludedProviderIds.has(asset.providerId)) continue;
    if (args.excludedSha256s.has(asset.sourceSha256)) continue;
    const score = scoreAsset(args.entry, asset);
    if (score > 0) scored.push({ asset, score });
  }
  if (scored.length === 0) return null;
  scored.sort((left, right) => {
    if (left.score !== right.score) return right.score - left.score;
    return left.asset.providerId < right.asset.providerId
      ? -1
      : left.asset.providerId > right.asset.providerId
        ? 1
        : 0;
  });
  return scored[0]?.asset ?? null;
}

function hasValidLocalFields(item: Record<string, unknown>): boolean {
  const stringsOk = REQUIRED_STRING_FIELDS.every(
    (k) => typeof item[k] === 'string'
  );
  return (
    stringsOk &&
    typeof item['durationMs'] === 'number' &&
    Array.isArray(item['tags']) &&
    Array.isArray(item['presets'])
  );
}

function parseLocalAssetEntry(item: unknown): LocalLibraryAsset | null {
  if (!isRecord(item)) return null;
  const provider = item['provider'];
  const license = item['license'];
  if (!isProvider(provider) || !isLicense(license)) return null;
  if (!hasValidLocalFields(item)) return null;
  const tagsRaw = item['tags'];
  const presetsRaw = item['presets'];
  const hintsRaw = item['soundHints'];
  return {
    provider,
    providerId: String(item['providerId']),
    sourcePath: String(item['sourcePath']),
    sourcePageUrl: String(item['sourcePageUrl']),
    creator: String(item['creator']),
    license,
    licenseUrl: String(item['licenseUrl']),
    licenseEvidence: String(item['licenseEvidence']),
    tags: Array.isArray(tagsRaw)
      ? tagsRaw.filter((t): t is string => typeof t === 'string')
      : [],
    presets: Array.isArray(presetsRaw)
      ? presetsRaw.filter(isSoundPresetName)
      : [],
    durationMs: Number(item['durationMs']),
    sourceSha256: String(item['sourceSha256']),
    ...(Array.isArray(hintsRaw)
      ? {
          soundHints: hintsRaw.filter(
            (h): h is string => typeof h === 'string'
          ),
        }
      : {}),
  };
}

export function parseLocalLibraryIndex(
  text: string
): readonly LocalLibraryAsset[] {
  const parsed: unknown = JSON.parse(text);
  if (!Array.isArray(parsed)) return [];
  const valid: LocalLibraryAsset[] = [];
  for (const item of parsed) {
    const entry = parseLocalAssetEntry(item);
    if (entry !== null) valid.push(entry);
  }
  return valid;
}
