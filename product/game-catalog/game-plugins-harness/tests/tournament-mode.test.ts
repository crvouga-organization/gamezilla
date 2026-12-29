import { expect, test } from 'bun:test';
import { openConformanceHarness } from './conformance-world';
import { hostTournament, savedTournaments } from './tournament-ui';

for (const [family, game, seats] of [
  ['quoridor', 'quoridor-hill', 4],
  ['word-tiles', 'word-tiles-3', 3],
  ['word-tiles', 'word-tiles-4', 4],
  ['light-cycles', 'light-cycles-3', 3],
  ['light-cycles', 'light-cycles-4', 4],
] as const) {
  test(game +
    ' saves the chosen tournament mode and seat count from the game menu', async () => {
    await using s = await openConformanceHarness();
    const { alice: ui } = await hostTournament(s, family);
    const mode = (id: string) => ui.get('tournament-mode-' + id);
    const modes = ui.get('tournament-mode');
    await mode(family).expect.visible();
    expect(await mode(family).attribute('aria-checked')).toBe('true');
    await mode('chess').expect.hidden();
    await mode(game).tap();
    expect(await modes.attribute('data-value')).toBe(game);
    expect(await mode(family).attribute('aria-checked')).toBe('false');

    await ui.get('tournament-create').tap();
    await ui.get('tournament-registration').expect.visible();
    await ui.get('tournament-leave').expect.visible();
    await modes.expect.hidden();
    const saved = await savedTournaments(s);
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ game, seats, first: null, limit: null });
    expect(saved[0]?.players).toHaveLength(1);
  }, 120_000);
}
