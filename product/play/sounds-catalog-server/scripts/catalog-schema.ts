import {
  isSoundPresetName,
  SOUND_PRESET_NAMES,
  SOUND_THEME_IDS,
  type SoundPresetName,
  type SoundThemeId,
} from '@platform/sounds-shared/sound-presets';
import { UI_CUES, type UiCue } from '@platform/sounds-shared/ui-cues';
import {
  GAME_AMBIENCE_THEMES,
  GAME_CUES,
  type GameAmbienceTheme,
  type GameCue,
} from '@platform/turn-game-shared/game-cue';
import { parseStrictYaml, type YamlLocation } from './yaml-strict';

export type FeedbackEventId =
  | `ui.${UiCue}`
  | `game.${GameCue}`
  | `ambience.${GameAmbienceTheme}`;

export const REQUIRED_EVENTS: readonly FeedbackEventId[] = [
  ...UI_CUES.map((cue): FeedbackEventId => `ui.${cue}`),
  ...GAME_CUES.map((cue): FeedbackEventId => `game.${cue}`),
  ...GAME_AMBIENCE_THEMES.map((theme): FeedbackEventId => `ambience.${theme}`),
];

export const VALID_THEMES: readonly SoundThemeId[] = SOUND_THEME_IDS;
export const SOUND_ID_PATTERN = /^[a-z][a-z0-9]*(?:\.[a-z][a-z0-9-]*)+$/;

const REQUIRED_EVENT_SET: ReadonlySet<string> = new Set(REQUIRED_EVENTS);
const VALID_THEME_SET: ReadonlySet<string> = new Set(VALID_THEMES);
const TOP_LEVEL_KEYS: ReadonlySet<string> = new Set([
  'sounds',
  'events',
  'themes',
]);
const SOUND_ENTRY_KEYS: ReadonlySet<string> = new Set([
  'description',
  'preset',
  'variants',
  'gainDb',
]);

export type SoundCatalogEntry = {
  readonly id: string;
  readonly description: string;
  readonly preset: SoundPresetName;
  readonly variants: number;
  readonly gainDb: number;
};

export type SoundCatalog = {
  readonly sounds: Readonly<Record<string, SoundCatalogEntry>>;
  readonly events: ReadonlyMap<FeedbackEventId, string | null>;
  readonly themes: ReadonlyMap<
    SoundThemeId,
    ReadonlyMap<FeedbackEventId, string | null>
  >;
  readonly locations: ReadonlyMap<string, YamlLocation>;
};

type CatalogDiagnostic = {
  readonly code: string;
  readonly path: string;
  readonly fieldPath: string;
  readonly line: number;
  readonly column: number;
  readonly reason: string;
  readonly next: string;
};

export type CatalogValidationResult =
  | { readonly ok: true; readonly catalog: SoundCatalog }
  | { readonly ok: false; readonly diagnostics: readonly CatalogDiagnostic[] };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

type ValidationContext = {
  readonly filePath: string;
  readonly locations: ReadonlyMap<string, YamlLocation>;
  readonly diagnostics: CatalogDiagnostic[];
};

function pushIssue(
  ctx: ValidationContext,
  issue: {
    readonly code: string;
    readonly fieldPath: string;
    readonly reason: string;
    readonly next: string;
  }
): void {
  const loc = ctx.locations.get(issue.fieldPath) ?? { line: 1, column: 1 };
  ctx.diagnostics.push({
    code: issue.code,
    path: ctx.filePath,
    fieldPath: issue.fieldPath,
    line: loc.line,
    column: loc.column,
    reason: issue.reason,
    next: issue.next,
  });
}

function parseVariantCount(
  ctx: ValidationContext,
  id: string,
  rawValue: unknown
): number | null {
  const variants = rawValue === undefined ? 1 : rawValue;
  if (
    typeof variants === 'number' &&
    Number.isInteger(variants) &&
    variants >= 1 &&
    variants <= 12
  ) {
    return variants;
  }
  pushIssue(ctx, {
    code: 'INVALID_VARIANT_COUNT',
    fieldPath: `sounds.${id}.variants`,
    reason: `Sound "${id}" variants must be an integer between 1 and 12.`,
    next: `Set sounds.${id}.variants to an integer from 1 to 12 (or omit for 1).`,
  });
  return null;
}

function parseGainDb(
  ctx: ValidationContext,
  id: string,
  rawValue: unknown
): number | null {
  const gainDb = rawValue === undefined ? 0 : rawValue;
  if (
    typeof gainDb === 'number' &&
    Number.isFinite(gainDb) &&
    gainDb >= -18 &&
    gainDb <= 6
  ) {
    return gainDb;
  }
  pushIssue(ctx, {
    code: 'INVALID_GAIN_DB',
    fieldPath: `sounds.${id}.gainDb`,
    reason: `Sound "${id}" gainDb must be a finite number between -18 and 6.`,
    next: `Set sounds.${id}.gainDb between -18 and 6 (or omit for 0 dB trim).`,
  });
  return null;
}

function validateSoundFields(
  ctx: ValidationContext,
  id: string,
  raw: Record<string, unknown>
): void {
  for (const key of Object.keys(raw)) {
    if (!SOUND_ENTRY_KEYS.has(key)) {
      pushIssue(ctx, {
        code: 'UNKNOWN_SOUND_FIELD',
        fieldPath: `sounds.${id}.${key}`,
        reason: `Unknown field "${key}" on sound "${id}".`,
        next: `Remove "${key}" — only description, preset, variants, and gainDb are allowed.`,
      });
    }
  }
}

function validateSoundEntry(
  ctx: ValidationContext,
  id: string,
  raw: unknown
): SoundCatalogEntry | null {
  if (!SOUND_ID_PATTERN.test(id)) {
    pushIssue(ctx, {
      code: 'INVALID_SOUND_ID',
      fieldPath: `sounds.${id}`,
      reason: `Sound ID "${id}" must use lowercase dotted segments (e.g. "tabletop.oak.place").`,
      next: `Rename "${id}" to lowercase dot-separated segments.`,
    });
  }
  if (!isRecord(raw)) {
    pushIssue(ctx, {
      code: 'INVALID_SOUND_ENTRY',
      fieldPath: `sounds.${id}`,
      reason: `Sound "${id}" must be a mapping with description and preset.`,
      next: `Define description and preset under sounds.${id}.`,
    });
    return null;
  }
  validateSoundFields(ctx, id, raw);
  const description =
    typeof raw['description'] === 'string' ? raw['description'].trim() : '';
  if (description.length < 4) {
    pushIssue(ctx, {
      code: 'BLANK_DESCRIPTION',
      fieldPath: `sounds.${id}.description`,
      reason: `Sound "${id}" must have a concise non-blank description.`,
      next: `Add a descriptive phrase under sounds.${id}.description.`,
    });
  }
  const presetRaw = raw['preset'];
  if (!isSoundPresetName(presetRaw)) {
    pushIssue(ctx, {
      code: 'UNKNOWN_PRESET',
      fieldPath: `sounds.${id}.preset`,
      reason: `Unknown preset "${String(presetRaw)}" on sound "${id}".`,
      next: `Set sounds.${id}.preset to one of: ${SOUND_PRESET_NAMES.join(', ')}.`,
    });
    return null;
  }
  const variants = parseVariantCount(ctx, id, raw['variants']);
  const gainDb = parseGainDb(ctx, id, raw['gainDb']);
  if (variants === null || gainDb === null) return null;
  return { id, description, preset: presetRaw, variants, gainDb };
}

function validateSoundsSection(
  ctx: ValidationContext,
  rawSounds: unknown
): Record<string, SoundCatalogEntry> {
  const sounds: Record<string, SoundCatalogEntry> = {};
  if (!isRecord(rawSounds)) {
    pushIssue(ctx, {
      code: 'MISSING_REQUIRED_SECTION',
      fieldPath: 'sounds',
      reason: 'Top-level "sounds" mapping is required.',
      next: `Add a "sounds:" mapping in ${ctx.filePath}.`,
    });
    return sounds;
  }
  for (const id of Object.keys(rawSounds).sort()) {
    const entry = validateSoundEntry(ctx, id, rawSounds[id]);
    if (entry !== null) sounds[id] = entry;
  }
  return sounds;
}

function validateEventTarget(args: {
  readonly ctx: ValidationContext;
  readonly fieldPath: string;
  readonly target: unknown;
  readonly sounds: Readonly<Record<string, SoundCatalogEntry>>;
  readonly referenced: Set<string>;
}): string | null | undefined {
  const { ctx, fieldPath, target, sounds, referenced } = args;
  if (target === null) return null;
  if (typeof target !== 'string' || target.trim().length === 0) {
    pushIssue(ctx, {
      code: 'INVALID_EVENT_VALUE',
      fieldPath,
      reason: `Event mapping at "${fieldPath}" must be a sound ID string or null.`,
      next: `Set ${fieldPath} to a sound ID defined in sounds or null for intentional silence.`,
    });
    return undefined;
  }
  if (!Object.hasOwn(sounds, target)) {
    pushIssue(ctx, {
      code: 'DANGLING_SOUND_REF',
      fieldPath,
      reason: `Event "${fieldPath}" references unknown sound "${target}".`,
      next: `Define "${target}" under sounds or bind ${fieldPath} to an existing sound ID.`,
    });
    return undefined;
  }
  referenced.add(target);
  return target;
}

function findRequiredEvent(key: string): FeedbackEventId | undefined {
  if (!REQUIRED_EVENT_SET.has(key)) return undefined;
  return REQUIRED_EVENTS.find((item) => item === key);
}

function validateEventEntries(args: {
  readonly ctx: ValidationContext;
  readonly rawMap: Record<string, unknown>;
  readonly pathPrefix: string;
  readonly sounds: Readonly<Record<string, SoundCatalogEntry>>;
  readonly referenced: Set<string>;
}): Map<FeedbackEventId, string | null> {
  const events = new Map<FeedbackEventId, string | null>();
  for (const eventKey of Object.keys(args.rawMap).sort()) {
    const fieldPath = `${args.pathPrefix}.${eventKey}`;
    const typedEvent = findRequiredEvent(eventKey);
    if (typedEvent === undefined) {
      pushIssue(args.ctx, {
        code: 'UNKNOWN_EVENT',
        fieldPath,
        reason: `Unknown feedback event "${eventKey}".`,
        next: `Remove "${eventKey}" from ${args.pathPrefix}.`,
      });
      continue;
    }
    const checked = validateEventTarget({
      ctx: args.ctx,
      fieldPath,
      target: args.rawMap[eventKey],
      sounds: args.sounds,
      referenced: args.referenced,
    });
    if (checked !== undefined) events.set(typedEvent, checked);
  }
  return events;
}

function validateEventsSection(
  ctx: ValidationContext,
  rawEvents: unknown,
  sounds: Readonly<Record<string, SoundCatalogEntry>>,
  referenced: Set<string>
): ReadonlyMap<FeedbackEventId, string | null> {
  let events = new Map<FeedbackEventId, string | null>();
  if (!isRecord(rawEvents)) {
    pushIssue(ctx, {
      code: 'MISSING_REQUIRED_SECTION',
      fieldPath: 'events',
      reason: 'Top-level "events" mapping is required.',
      next: `Add an exhaustive "events:" mapping in ${ctx.filePath}.`,
    });
  } else {
    events = validateEventEntries({
      ctx,
      rawMap: rawEvents,
      pathPrefix: 'events',
      sounds,
      referenced,
    });
  }
  for (const requiredEvent of REQUIRED_EVENTS) {
    if (!events.has(requiredEvent)) {
      pushIssue(ctx, {
        code: 'MISSING_EVENT',
        fieldPath: 'events',
        reason: `Required feedback event "${requiredEvent}" is missing from events.`,
        next: `Bind "${requiredEvent}" to a sound ID or null under events in ${ctx.filePath}.`,
      });
    }
  }
  return events;
}

function validateThemesSection(
  ctx: ValidationContext,
  rawThemes: unknown,
  sounds: Readonly<Record<string, SoundCatalogEntry>>,
  referenced: Set<string>
): ReadonlyMap<SoundThemeId, ReadonlyMap<FeedbackEventId, string | null>> {
  const result = new Map<
    SoundThemeId,
    ReadonlyMap<FeedbackEventId, string | null>
  >();
  for (const theme of VALID_THEMES)
    result.set(theme, new Map<FeedbackEventId, string | null>());
  if (rawThemes === undefined) return result;
  if (!isRecord(rawThemes)) {
    pushIssue(ctx, {
      code: 'INVALID_THEMES_SECTION',
      fieldPath: 'themes',
      reason: 'Top-level "themes" must be a mapping keyed by theme name.',
      next: `Use a mapping under "themes:" with keys from: ${VALID_THEMES.join(', ')}.`,
    });
    return result;
  }
  for (const themeKey of Object.keys(rawThemes).sort()) {
    const typedTheme = VALID_THEME_SET.has(themeKey)
      ? VALID_THEMES.find((item) => item === themeKey)
      : undefined;
    if (typedTheme === undefined) {
      pushIssue(ctx, {
        code: 'UNKNOWN_THEME',
        fieldPath: `themes.${themeKey}`,
        reason: `Unknown theme "${themeKey}".`,
        next: `Use one of the registered themes: ${VALID_THEMES.join(', ')}.`,
      });
      continue;
    }
    const rawOverrides = rawThemes[themeKey];
    if (!isRecord(rawOverrides)) {
      pushIssue(ctx, {
        code: 'INVALID_THEME_ENTRY',
        fieldPath: `themes.${typedTheme}`,
        reason: `Theme "${typedTheme}" must map event IDs to sound IDs or null.`,
        next: `Define event overrides under themes.${typedTheme}.`,
      });
      continue;
    }
    result.set(
      typedTheme,
      validateEventEntries({
        ctx,
        rawMap: rawOverrides,
        pathPrefix: `themes.${typedTheme}`,
        sounds,
        referenced,
      })
    );
  }
  return result;
}

function checkRootKeysAndUnbound(
  ctx: ValidationContext,
  root: Record<string, unknown>,
  sounds: Readonly<Record<string, SoundCatalogEntry>>,
  referenced: ReadonlySet<string>
): void {
  for (const key of Object.keys(root).sort()) {
    if (!TOP_LEVEL_KEYS.has(key)) {
      pushIssue(ctx, {
        code: 'UNKNOWN_TOP_LEVEL_FIELD',
        fieldPath: key,
        reason: `Unknown top-level field "${key}".`,
        next: `Remove "${key}" — only sounds, events, and themes are allowed.`,
      });
    }
  }
  for (const id of Object.keys(sounds).sort()) {
    if (!referenced.has(id)) {
      pushIssue(ctx, {
        code: 'UNBOUND_SOUND',
        fieldPath: `sounds.${id}`,
        reason: `Sound "${id}" is declared but never bound to any event or theme.`,
        next: `Bind "${id}" under events/themes or remove sounds.${id}.`,
      });
    }
  }
}

export function validateCatalogYaml(
  text: string,
  filePath = 'platform/sounds/sounds-shared/sounds.yaml'
): CatalogValidationResult {
  const parsed = parseStrictYaml(text, filePath);
  if (!parsed.ok) return { ok: false, diagnostics: parsed.diagnostics };
  const ctx: ValidationContext = {
    filePath,
    locations: parsed.locations,
    diagnostics: [],
  };
  if (!isRecord(parsed.value)) {
    pushIssue(ctx, {
      code: 'INVALID_ROOT',
      fieldPath: '',
      reason: 'Root of sounds.yaml must be a YAML mapping.',
      next: `Define top-level "sounds:" and "events:" mappings in ${filePath}.`,
    });
    return { ok: false, diagnostics: ctx.diagnostics };
  }
  const sounds = validateSoundsSection(ctx, parsed.value['sounds']);
  const referenced = new Set<string>();
  const events = validateEventsSection(
    ctx,
    parsed.value['events'],
    sounds,
    referenced
  );
  const themes = validateThemesSection(
    ctx,
    parsed.value['themes'],
    sounds,
    referenced
  );
  checkRootKeysAndUnbound(ctx, parsed.value, sounds, referenced);
  if (ctx.diagnostics.length > 0) {
    return { ok: false, diagnostics: ctx.diagnostics };
  }
  return {
    ok: true,
    catalog: { sounds, events, themes, locations: parsed.locations },
  };
}
