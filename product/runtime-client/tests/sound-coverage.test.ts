import { expect, test } from 'bun:test';
import { UI_SOUND_THEME } from '@platform/design-system-client/testing';
import {
  GAME_AMBIENCE_SOUNDS,
  GAME_CUE_SOUNDS,
  gameAmbienceSoundFor,
  gameCueSoundFor,
} from '@platform/game-sensory-client/testing';
import { SOUND_THEME_IDS } from '@platform/sounds-shared/sound-presets';
import { type SoundId, sounds } from '@platform/sounds-shared/sounds.generated';

function addNonNull(
  into: Set<SoundId>,
  values: Iterable<SoundId | null>
): void {
  for (const id of values) {
    if (id !== null) into.add(id);
  }
}

function playedAcrossThemes(): ReadonlySet<SoundId> {
  const played = new Set<SoundId>();
  addNonNull(played, Object.values(UI_SOUND_THEME));
  addNonNull(played, Object.values(GAME_CUE_SOUNDS));
  addNonNull(played, Object.values(GAME_AMBIENCE_SOUNDS));
  const gameCues = Object.keys(GAME_CUE_SOUNDS).filter(
    (k): k is keyof typeof GAME_CUE_SOUNDS => Object.hasOwn(GAME_CUE_SOUNDS, k)
  );
  const ambienceThemes = Object.keys(GAME_AMBIENCE_SOUNDS).filter(
    (k): k is keyof typeof GAME_AMBIENCE_SOUNDS =>
      Object.hasOwn(GAME_AMBIENCE_SOUNDS, k)
  );
  for (const theme of SOUND_THEME_IDS) {
    addNonNull(
      played,
      gameCues.map((cue) => gameCueSoundFor(cue, theme))
    );
    addNonNull(
      played,
      ambienceThemes.map((amb) => gameAmbienceSoundFor(amb, theme))
    );
  }
  return played;
}

test('every sound in the generated catalog is played by a cue or theme override', () => {
  const played = playedAcrossThemes();
  const unused = sounds.ids.filter((id) => !played.has(id));
  expect(unused).toEqual([]);
});

test('every sound a theme plays is in the generated catalog', () => {
  const ids = new Set<string>(sounds.ids);
  const missing = [...playedAcrossThemes()].filter((id) => !ids.has(id));
  expect(missing).toEqual([]);
});
