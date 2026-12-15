import { parseSoundSourceTag } from '@pkgs/sounds-shared-ts/sound-evidence';
import {
  SOUND_THEME_IDS,
  type SoundThemeId,
} from '@pkgs/sounds-shared-ts/sound-presets';
import { sounds } from '@pkgs/sounds-shared-ts/sounds.generated';
import { UI_CUES, type UiCue } from '@pkgs/ui-root-client-ts/theme-context';

function cuesBySource(
  soundSourceKey: (source: string) => string
): ReadonlyMap<string, readonly UiCue[]> {
  const bySource = new Map<string, Set<UiCue>>();
  const themes: readonly (undefined | SoundThemeId)[] = [
    undefined,
    ...SOUND_THEME_IDS,
  ];
  for (const cue of UI_CUES) {
    for (const theme of themes) {
      const family = sounds.forEvent(`ui.${cue}`, theme);
      if (family === null) continue;
      for (const variant of family.variants) {
        const key = soundSourceKey(variant.url);
        const existing = bySource.get(key) ?? new Set<UiCue>();
        existing.add(cue);
        bySource.set(key, existing);
      }
    }
  }
  const result = new Map<string, readonly UiCue[]>();
  for (const [key, cueSet] of bySource.entries()) {
    result.set(key, [...cueSet]);
  }
  return result;
}

export function createFeedbackReader(key: (source: string) => string) {
  const cues = cuesBySource(key);
  return (played: readonly unknown[]): readonly string[] =>
    played.flatMap((source): readonly string[] => {
      if (typeof source !== 'string') return [];
      const tag = parseSoundSourceTag(source);
      if (tag?.kind === 'event' && tag.value.startsWith('ui.')) {
        return [tag.value.slice('ui.'.length)];
      }
      return cues.get(key(source)) ?? [];
    });
}
