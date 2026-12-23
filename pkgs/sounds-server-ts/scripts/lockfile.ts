import {
  isSoundPresetName,
  type SoundPresetName,
} from '@pkgs/sounds-shared-ts/sound-presets';

export type SoundProviderId = 'kenney-cc0' | 'sfxmint' | 'project-original';

export type SoundLicenseId = 'CC0-1.0' | 'PROJECT-ORIGINAL';

export type LockedSoundSlot = {
  readonly slot: number;
  readonly provider: SoundProviderId;
  readonly providerId: string;
  readonly sourcePageUrl: string;
  readonly creator: string;
  readonly license: SoundLicenseId;
  readonly licenseUrl: string;
  readonly licenseEvidence: string;
  readonly sourcePath: string;
  readonly sourceSha256: string;
  readonly recipeKey: string;
  readonly finalPath: string;
  readonly finalSha256: string;
  readonly durationMs: number;
  readonly peakDecibels: number;
  readonly loudnessDecibels: number;
  readonly onsetMs: number;
  readonly tailFloorDecibels: number;
  readonly descriptionHash: string;
};

export type LockedSoundFamily = {
  readonly preset: SoundPresetName;
  readonly slots: readonly LockedSoundSlot[];
};

export type SoundLockfile = {
  readonly version: 1;
  readonly sounds: Readonly<Record<string, LockedSoundFamily>>;
};

export const CC0_LICENSE_URL =
  'https://creativecommons.org/publicdomain/zero/1.0/';

const SHA256_PATTERN = /^[a-f0-9]{64}$/;
const DISALLOWED_ORIGIN_PATTERNS: readonly RegExp[] = [
  /elevenlabs/i,
  /\/api\/v1\/orders/i,
  /private[-_ ]?ai/i,
  /ai[-_ ]?studio/i,
  /generate[-_ ]?sound/i,
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isProviderId(value: unknown): value is SoundProviderId {
  return (
    value === 'kenney-cc0' ||
    value === 'sfxmint' ||
    value === 'project-original'
  );
}

function isLicenseId(value: unknown): value is SoundLicenseId {
  return value === 'CC0-1.0' || value === 'PROJECT-ORIGINAL';
}

function hasDisallowedOrigin(slot: LockedSoundSlot): boolean {
  const fields = [
    slot.providerId,
    slot.sourcePageUrl,
    slot.creator,
    slot.licenseEvidence,
    slot.sourcePath,
  ];
  return fields.some((field) =>
    DISALLOWED_ORIGIN_PATTERNS.some((pattern) => pattern.test(field))
  );
}

function checkThirdPartyProvenance(slot: LockedSoundSlot): readonly string[] {
  const errors: string[] = [];
  if (slot.license !== 'CC0-1.0') {
    errors.push(
      `Third-party provider "${slot.provider}" must be licensed CC0-1.0 (got "${slot.license}").`
    );
  }
  if (slot.licenseUrl !== CC0_LICENSE_URL) {
    errors.push(
      `Third-party licenseUrl must be "${CC0_LICENSE_URL}" (got "${slot.licenseUrl}").`
    );
  }
  if (!slot.sourcePageUrl.startsWith('https://')) {
    errors.push(
      `Third-party sourcePageUrl must be a canonical https:// URL (got "${slot.sourcePageUrl}").`
    );
  }
  if (
    slot.provider === 'sfxmint' &&
    !slot.sourcePageUrl.startsWith('https://sfxmint.com/sounds/')
  ) {
    errors.push(
      `SFXMint sourcePageUrl must point to the public CC0 library under https://sfxmint.com/sounds/ (got "${slot.sourcePageUrl}").`
    );
  }
  return errors;
}

function isProjectOriginalLicense(license: string): boolean {
  return license === 'CC0-1.0' || license === 'PROJECT-ORIGINAL';
}

export function provenanceViolations(slot: LockedSoundSlot): readonly string[] {
  const errors: string[] = [];
  if (hasDisallowedOrigin(slot)) {
    errors.push(
      `Disallowed generated/restricted audio origin in ${slot.providerId} (${slot.sourcePageUrl}).`
    );
  }
  if (slot.provider !== 'project-original') {
    errors.push(...checkThirdPartyProvenance(slot));
  } else if (!isProjectOriginalLicense(slot.license)) {
    errors.push(`Invalid project-original license "${slot.license}".`);
  }
  if (!SHA256_PATTERN.test(slot.sourceSha256)) {
    errors.push(`Invalid sourceSha256 "${slot.sourceSha256}".`);
  }
  if (!SHA256_PATTERN.test(slot.finalSha256)) {
    errors.push(`Invalid finalSha256 "${slot.finalSha256}".`);
  }
  if (slot.licenseEvidence.trim().length === 0) {
    errors.push('Missing licenseEvidence path.');
  }
  return errors;
}

const SLOT_NUMBER_KEYS = [
  'slot',
  'durationMs',
  'peakDecibels',
  'loudnessDecibels',
  'onsetMs',
  'tailFloorDecibels',
] as const;

const SLOT_STRING_KEYS = [
  'providerId',
  'sourcePageUrl',
  'creator',
  'licenseUrl',
  'licenseEvidence',
  'sourcePath',
  'sourceSha256',
  'recipeKey',
  'finalPath',
  'finalSha256',
  'descriptionHash',
] as const;

function hasValidSlotFields(raw: Record<string, unknown>): boolean {
  const validNums = SLOT_NUMBER_KEYS.every(
    (k) => typeof raw[k] === 'number' && Number.isFinite(raw[k])
  );
  const validStrings = SLOT_STRING_KEYS.every(
    (k) => typeof raw[k] === 'string'
  );
  return validNums && validStrings;
}

function parseSlot(raw: unknown): LockedSoundSlot | null {
  if (!isRecord(raw)) return null;
  const provider = raw['provider'];
  const license = raw['license'];
  if (!isProviderId(provider) || !isLicenseId(license)) return null;
  if (!hasValidSlotFields(raw)) return null;
  return {
    slot: Number(raw['slot']),
    provider,
    providerId: String(raw['providerId']),
    sourcePageUrl: String(raw['sourcePageUrl']),
    creator: String(raw['creator']),
    license,
    licenseUrl: String(raw['licenseUrl']),
    licenseEvidence: String(raw['licenseEvidence']),
    sourcePath: String(raw['sourcePath']),
    sourceSha256: String(raw['sourceSha256']),
    recipeKey: String(raw['recipeKey']),
    finalPath: String(raw['finalPath']),
    finalSha256: String(raw['finalSha256']),
    durationMs: Number(raw['durationMs']),
    peakDecibels: Number(raw['peakDecibels']),
    loudnessDecibels: Number(raw['loudnessDecibels']),
    onsetMs: Number(raw['onsetMs']),
    tailFloorDecibels: Number(raw['tailFloorDecibels']),
    descriptionHash: String(raw['descriptionHash']),
  };
}

function parseLockedFamily(rawFamily: unknown): LockedSoundFamily | null {
  if (
    !isRecord(rawFamily) ||
    !isSoundPresetName(rawFamily['preset']) ||
    !Array.isArray(rawFamily['slots'])
  ) {
    return null;
  }
  const slots: LockedSoundSlot[] = [];
  for (const rawSlot of rawFamily['slots']) {
    const slot = parseSlot(rawSlot);
    if (slot === null) return null;
    slots.push(slot);
  }
  slots.sort((left, right) => left.slot - right.slot);
  return { preset: rawFamily['preset'], slots };
}

export function emptyLockfile(): SoundLockfile {
  return { version: 1, sounds: {} };
}

export function parseLockfile(text: string): SoundLockfile | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (
    !isRecord(parsed) ||
    parsed['version'] !== 1 ||
    !isRecord(parsed['sounds'])
  ) {
    return null;
  }
  const sounds: Record<string, LockedSoundFamily> = {};
  for (const id of Object.keys(parsed['sounds']).sort()) {
    const family = parseLockedFamily(parsed['sounds'][id]);
    if (family === null) return null;
    sounds[id] = family;
  }
  return { version: 1, sounds };
}

function canonicalSlot(slot: LockedSoundSlot): LockedSoundSlot {
  return {
    slot: slot.slot,
    provider: slot.provider,
    providerId: slot.providerId,
    sourcePageUrl: slot.sourcePageUrl,
    creator: slot.creator,
    license: slot.license,
    licenseUrl: slot.licenseUrl,
    licenseEvidence: slot.licenseEvidence,
    sourcePath: slot.sourcePath,
    sourceSha256: slot.sourceSha256,
    recipeKey: slot.recipeKey,
    finalPath: slot.finalPath,
    finalSha256: slot.finalSha256,
    durationMs: slot.durationMs,
    peakDecibels: slot.peakDecibels,
    loudnessDecibels: slot.loudnessDecibels,
    onsetMs: slot.onsetMs,
    tailFloorDecibels: slot.tailFloorDecibels,
    descriptionHash: slot.descriptionHash,
  };
}

export function serializeLockfile(lockfile: SoundLockfile): string {
  const orderedSounds: Record<string, LockedSoundFamily> = {};
  for (const id of Object.keys(lockfile.sounds).sort()) {
    const family = lockfile.sounds[id];
    if (family === undefined) continue;
    orderedSounds[id] = {
      preset: family.preset,
      slots: [...family.slots]
        .sort((left, right) => left.slot - right.slot)
        .map(canonicalSlot),
    };
  }
  return `${JSON.stringify({ version: 1, sounds: orderedSounds }, null, 2)}\n`;
}
