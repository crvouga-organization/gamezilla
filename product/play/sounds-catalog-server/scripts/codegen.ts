import { SOUND_PRESETS } from '@platform/sounds-shared/sound-presets';
import {
  REQUIRED_EVENTS,
  type SoundCatalog,
  VALID_THEMES,
} from './catalog-schema';
import type { SoundLockfile } from './lockfile';

function quote(value: string): string {
  return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
}

function relativeImportAsset(finalPath: string): string {
  const normalized = finalPath.replace(/\\/g, '/').replace(/^\/+/, '');
  return `../${normalized}`;
}

function buildUrlTableAndSpecs(
  soundIds: readonly string[],
  catalog: SoundCatalog,
  lockfile: SoundLockfile
): {
  readonly urlLines: readonly string[];
  readonly specLines: readonly string[];
} {
  const urlLines: string[] = [];
  const specLines: string[] = [];
  for (const id of soundIds) {
    const spec = catalog.sounds[id];
    const locked = lockfile.sounds[id];
    if (
      spec === undefined ||
      locked === undefined ||
      locked.slots.length === 0
    ) {
      throw new Error(
        `Cannot generate client: missing locked slots for "${id}".`
      );
    }
    const preset = SOUND_PRESETS[spec.preset];
    const gain = Number((preset.gain * 10 ** (spec.gainDb / 20)).toFixed(4));
    const slots = [...locked.slots].sort((a, b) => a.slot - b.slot);
    const start = urlLines.length;
    for (const slot of slots) {
      const rel = quote(relativeImportAsset(slot.finalPath));
      urlLines.push(`  new URL(${rel}, import.meta.url).href,`);
    }
    const durations = slots.map((s) => String(s.durationMs));
    const line = `  ${quote(id)}: [${quote(spec.preset)}, ${String(gain)}, ${String(start)}, ${durations.join(', ')}],`;
    if (line.length <= 80) {
      specLines.push(line);
    } else {
      specLines.push(
        `  ${quote(id)}: [`,
        `    ${quote(spec.preset)},`,
        `    ${String(gain)},`,
        `    ${String(start)},`,
        ...durations.map((duration) => `    ${duration},`),
        '  ],'
      );
    }
  }
  return { urlLines, specLines };
}

function formatBaseEventLines(catalog: SoundCatalog): string {
  return [...REQUIRED_EVENTS]
    .sort()
    .map((eventId) => {
      const target = catalog.events.get(eventId) ?? null;
      return `  ${quote(eventId)}: ${target === null ? 'null' : quote(target)},`;
    })
    .join('\n');
}

function formatThemeOverrideSections(catalog: SoundCatalog): readonly string[] {
  return VALID_THEMES.map((theme) => {
    const overrides = catalog.themes.get(theme);
    const entries: string[] = [];
    for (const eventId of [...REQUIRED_EVENTS].sort()) {
      if (overrides === undefined || !overrides.has(eventId)) continue;
      const target = overrides.get(eventId) ?? null;
      entries.push(
        `    ${quote(eventId)}: ${target === null ? 'null' : quote(target)},`
      );
    }
    return entries.length === 0
      ? `  ${theme}: {},`
      : `  ${theme}: {\n${entries.join('\n')}\n  },`;
  });
}

function formatClientHeader(hasSounds: boolean): readonly string[] {
  const importLines = hasSounds
    ? [
        'import {',
        '  buildSoundFamilies,',
        '  type SoundFamily,',
        '  type SoundFamilySpec,',
        '  type SoundThemeId,',
        "} from './sound-presets';",
      ]
    : [
        'import type {',
        '  SoundFamily,',
        '  SoundThemeId,',
        "} from './sound-presets';",
      ];
  return [
    ...importLines,
    '',
    'export const SOUNDS_GENERATED_META = {',
    "  command: 'bun run sounds:warm',",
    "  catalog: 'platform/sounds/sounds-shared/sounds.yaml',",
    '} as const;',
    '',
  ];
}

function formatClientFooter(): readonly string[] {
  return [
    'export function isSoundId(value: string): value is SoundId {',
    '  return Object.hasOwn(soundFamilies, value);',
    '}',
    '',
    'const SOUND_IDS: readonly SoundId[] =',
    '  Object.keys(soundFamilies).filter(isSoundId);',
    '',
    'function resolveEventId(',
    '  event: FeedbackEventId,',
    '  theme?: SoundThemeId',
    '): SoundId | null {',
    '  if (theme !== undefined) {',
    '    const overrides = themeOverrides[theme];',
    '    if (Object.hasOwn(overrides, event)) return overrides[event] ?? null;',
    '  }',
    '  return baseEvents[event];',
    '}',
    '',
    'export const sounds = {',
    '  ids: SOUND_IDS,',
    '  get<Id extends SoundId>(id: Id): (typeof soundFamilies)[Id] {',
    '    return soundFamilies[id];',
    '  },',
    '  forEvent(',
    '    event: FeedbackEventId,',
    '    theme?: SoundThemeId',
    '  ): SoundFamily<SoundId> | null {',
    '    const id = resolveEventId(event, theme);',
    '    return id === null ? null : soundFamilies[id];',
    '  },',
    '  eventIdFor(event: FeedbackEventId, theme?: SoundThemeId): SoundId | null {',
    '    return resolveEventId(event, theme);',
    '  },',
    '} as const;',
    '',
  ];
}

export function generateClientSource(
  catalog: SoundCatalog,
  lockfile: SoundLockfile
): string {
  const soundIds = Object.keys(catalog.sounds).sort();
  const hasSounds = soundIds.length > 0;
  const { urlLines, specLines } = buildUrlTableAndSpecs(
    soundIds,
    catalog,
    lockfile
  );
  const familiesSection = hasSounds
    ? [
        'const ASSET_URLS = [',
        ...urlLines,
        '] as const;',
        '',
        'const FAMILY_SPECS = {',
        ...specLines,
        '} as const satisfies Readonly<Record<string, SoundFamilySpec>>;',
        '',
        'const soundFamilies = buildSoundFamilies(ASSET_URLS, FAMILY_SPECS);',
      ]
    : [
        'const soundFamilies = {} as const satisfies Readonly<',
        '  Record<string, SoundFamily>',
        '>;',
      ];
  return [
    ...formatClientHeader(hasSounds),
    ...familiesSection,
    '',
    'export type SoundId = keyof typeof soundFamilies;',
    '',
    'const baseEvents = {',
    formatBaseEventLines(catalog),
    '} as const satisfies Readonly<Record<string, SoundId | null>>;',
    '',
    'export type FeedbackEventId = keyof typeof baseEvents;',
    '',
    'type ThemeMap = Partial<Readonly<Record<FeedbackEventId, SoundId | null>>>;',
    '',
    'const themeOverrides: Readonly<Record<SoundThemeId, ThemeMap>> = {',
    ...formatThemeOverrideSections(catalog),
    '};',
    '',
    ...formatClientFooter(),
  ].join('\n');
}
