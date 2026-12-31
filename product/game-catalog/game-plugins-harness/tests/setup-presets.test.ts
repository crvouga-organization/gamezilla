import { expect, test } from 'bun:test';
import {
  createTurnGames,
  gameSides,
} from '@platform/turn-game-shared/game-rules';
import { presetChanges } from '@product/game-menu-client/game-frame-contract';
import { GAME_CLIENT_DEFINITIONS } from '@product/game-plugins-client/game-plugins.client';
import { PLAYABLE_GAME_DEFINITIONS } from '@product/game-plugins-shared/game-plugins';
import { gameSessionChoiceSchema } from '@product/game-session-shared/game-session-choice';
import { configuredGameSession } from '@product/game-session-shared/game-session-options';
import { newGameSession } from '@product/game-session-shared/game-session-state';
import { setupPreference } from '@product/profile-shared/setup-preference';
import { present } from './present-value';

for (const game of PLAYABLE_GAME_DEFINITIONS) {
  if (!game.capabilities['vs-bot']) continue;
  test(`${game.id} offers distinct presets its session accepts`, () => {
    const client = present(
      GAME_CLIENT_DEFINITIONS.find((each) => each.id === game.id),
      game.id
    );
    const frame = present(client.presentation, game.id).frame;
    const presets = frame.presets ?? [];
    expect(presets.length).toBeGreaterThan(1);
    expect(new Set(presets.map((p) => p.id)).size).toBe(presets.length);
    const rules = createTurnGames([game.registration]);
    const initial = game.registration.rules.initial();
    const sides = gameSides(game.registration.rules);
    const results = new Set<string>();
    for (const preset of presets) {
      expect(
        setupPreference.safeParse({ game: game.id, preset: preset.id }).success
      ).toBe(true);
      let session = newGameSession({
        id: 'preset',
        creator: 'alice',
        mode: 'vs-bot',
        position: initial,
        sides,
      });
      for (const change of presetChanges(game.registration, frame, preset)) {
        const choice = gameSessionChoiceSchema.parse({
          ...change,
          gameId: session.id,
          revision: session.revision,
        });
        const result = configuredGameSession(session, choice, 'alice', rules);
        expect(result.reason).toBe('');
        session = result.game;
      }
      expect(session.minutes).toBe(preset.clock?.minutes ?? 0);
      expect(session.increment).toBe(preset.clock?.increment ?? 0);
      if (preset.option) {
        const group = present(
          frame.options.find((o) => o.id === preset.option?.group),
          preset.id
        );
        expect(group.read(session.fen)).toBe(preset.option.value);
      }
      results.add(
        JSON.stringify([session.fen, session.minutes, session.increment])
      );
    }
    expect(results.size).toBe(presets.length);
  });
}
