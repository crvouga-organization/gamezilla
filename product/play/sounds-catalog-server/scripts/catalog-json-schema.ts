import { SOUND_PRESET_NAMES } from '@platform/sounds-shared/sound-presets';
import {
  REQUIRED_EVENTS,
  SOUND_ID_PATTERN,
  VALID_THEMES,
} from './catalog-schema';

function buildSoundEntrySchema(): Record<string, unknown> {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['description', 'preset'],
    properties: {
      description: {
        type: 'string',
        minLength: 4,
        description:
          'Concise physical/musical sound description used as both search query and audition criterion.',
      },
      preset: {
        type: 'string',
        enum: [...SOUND_PRESET_NAMES],
        description:
          'Shared preset controlling bus, layer, mastering recipe, gain, cooldown, and polyphony.',
      },
      variants: {
        type: 'integer',
        minimum: 1,
        maximum: 12,
        default: 1,
        description:
          'Number of distinct takes to resolve (use 3-6 for frequent tabletop contacts).',
      },
      gainDb: {
        type: 'number',
        minimum: -18,
        maximum: 6,
        default: 0,
        description:
          'Optional playback mix trim in dB on top of preset gain. Changing gainDb updates sounds.generated.ts with zero audio rewrites.',
      },
    },
  };
}

function buildWorkflowMetadata(): Record<string, unknown> {
  return {
    auditionRoute:
      'Storybook: Foundations/SoundAudition (story id: foundations-sound-audition)',
    commands: {
      plan: 'bun run sounds:plan -- --json',
      warm: 'bun run sounds:warm',
      warmOffline: 'bun run sounds:warm -- --offline',
      warmSingleCue: 'bun run sounds:warm -- --cue <soundId>',
      replaceTake: 'bun run sounds:warm -- --replace <soundId>/<slot>',
      check: 'bun run sounds:check -- --json',
    },
    exampleYamlEdit: {
      intent:
        'Add a dedicated 3-take check chime for existing event game.check with zero handwritten TypeScript edits.',
      yamlDiff: [
        'sounds:',
        '+ tabletop.oak.check:',
        '+   preset: feedback',
        '+   description: warm oak wooden check chime',
        '+   variants: 3',
        'events:',
        '- game.check: motif.check',
        '+ game.check: tabletop.oak.check',
      ],
      resultingFiles: [
        'platform/sounds/sounds-shared/sounds.yaml',
        'platform/sounds/sounds-shared/sounds.lock.json',
        'platform/sounds/sounds-shared/assets/tabletop-oak-check/1.mp3',
        'platform/sounds/sounds-shared/assets/tabletop-oak-check/2.mp3',
        'platform/sounds/sounds-shared/assets/tabletop-oak-check/3.mp3',
        'platform/sounds/sounds-shared/src/sounds.generated.ts',
      ],
    },
    recovery: {
      resumeInterruptedWarm:
        'Re-run `bun run sounds:warm -- --cue <soundId>` (prior valid slots are checkpointed in sounds.lock.json and reused with zero extra requests).',
      replaceOneTake:
        'Run `bun run sounds:warm -- --replace <soundId>/<slot>` to swap only that take while preserving every other locked slot.',
      resolveLicenseRejection:
        'Select a CC0-1.0 master from Kenney CC0 packs or the SFXMint public library (https://sfxmint.com/sounds/), commit its JSON license evidence under platform/sounds/sounds-shared/licenses/, and re-run `bun run sounds:warm`. Never use ElevenLabs SFX or SFXMint private AI orders (/api/v1/orders).',
    },
  };
}

function generateCatalogJsonSchema(): Record<string, unknown> {
  const eventProperties: Record<string, unknown> = {};
  const themeOverrideProperties: Record<string, unknown> = {};
  for (const eventId of REQUIRED_EVENTS) {
    const valueSchema = {
      type: ['string', 'null'],
      pattern: SOUND_ID_PATTERN.source,
      description: `Sound ID bound to ${eventId}, or null for intentional silence.`,
    };
    eventProperties[eventId] = valueSchema;
    themeOverrideProperties[eventId] = valueSchema;
  }
  const themeProperties: Record<string, unknown> = {};
  for (const theme of VALID_THEMES) {
    themeProperties[theme] = {
      type: 'object',
      description: `Sparse sound overrides for the "${theme}" theme. Omitted events inherit from events.`,
      additionalProperties: false,
      properties: themeOverrideProperties,
    };
  }
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    title: 'Sound Catalog (sounds.yaml)',
    description:
      'Single hand-edited sound catalog owned by the design system. Workflow: edit sounds.yaml -> run `bun run sounds:plan --json` to preview -> run `bun run sounds:warm` to resolve/process/codegen -> run `bun run sounds:check` to verify offline. Replace one take with `bun run sounds:warm -- --replace <soundId>/<slot>`. Audition in Storybook at Foundations/SoundAudition (id: foundations-sound-audition). Third-party imports must be CC0-1.0 only (Kenney CC0 packs or SFXMint public CC0 library); ElevenLabs SFX and private AI generations are excluded.',
    type: 'object',
    additionalProperties: false,
    required: ['sounds', 'events'],
    properties: {
      sounds: {
        type: 'object',
        description:
          'Map of sound family IDs (dot-separated lowercase) to concise description, preset, and optional variant count (default 1).',
        additionalProperties: false,
        patternProperties: {
          [SOUND_ID_PATTERN.source]: buildSoundEntrySchema(),
        },
      },
      events: {
        type: 'object',
        description:
          'Exhaustive mapping for every semantic FeedbackEventId. Use null for intentional silence; omitting an event is an error.',
        additionalProperties: false,
        required: [...REQUIRED_EVENTS],
        properties: eventProperties,
      },
      themes: {
        type: 'object',
        description:
          'Optional sparse per-theme overrides resolved at build time. Omitted events inherit from base events; null silences in that theme.',
        additionalProperties: false,
        properties: themeProperties,
      },
    },
    'x-sound-workflow': buildWorkflowMetadata(),
  };
}

function compactShortArrays(json: string): string {
  return json.replace(
    /\[\n(\s+)"([^"]+)",\n\s+"([^"]+)"\n\s+\]/g,
    '["$2", "$3"]'
  );
}

export function serializeCatalogJsonSchema(): string {
  const raw = JSON.stringify(generateCatalogJsonSchema(), null, 2);
  return `${compactShortArrays(raw)}\n`;
}
