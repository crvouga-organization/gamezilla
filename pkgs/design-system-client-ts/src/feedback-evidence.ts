import { soundAssetUrls } from '@pkgs/sounds-shared-ts/sound-urls';
import { UI_CUES, type UiCue } from '@pkgs/ui-root-client-ts/theme-context';
import { UI_SOUND_THEME } from './ui-sound-theme';

const ASSET_URLS: Readonly<Record<string, string>> = soundAssetUrls;

function cuesBySource(
  soundSourceKey: (source: string) => string
): ReadonlyMap<string, readonly UiCue[]> {
  const bySource = new Map<string, UiCue[]>();
  for (const cue of UI_CUES) {
    const key = soundSourceKey(ASSET_URLS[UI_SOUND_THEME[cue]] ?? '');
    bySource.set(key, [...(bySource.get(key) ?? []), cue]);
  }
  return bySource;
}

export function createFeedbackReader(key: (source: string) => string) {
  const cues = cuesBySource(key);
  return (played: readonly unknown[]): readonly string[] =>
    played.flatMap((source) =>
      typeof source === 'string' ? (cues.get(key(source)) ?? []) : []
    );
}
