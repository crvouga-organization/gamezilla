import { expect, test } from 'bun:test';
import { pickGame } from '@libs/game-session-harness-ts/game-navigation';
import { TournamentsAttr } from '@libs/game-session-shared-ts/space-tournament';
import { actorUi } from '@libs/harness-ts/actor-ui';
import { signInWithGoogle } from '@libs/harness-ts/auth-actions';
import { startSpace } from '@libs/spaces-harness-ts/space-actions';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { openConformanceHarness } from './conformance-world';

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
    await s.apply(signInWithGoogle, 'alice');
    await s.apply(startSpace, 'alice');
    await s.apply(pickGame, 'alice', family);
    const ui = await s.read(actorUi, 'alice');
    await ui.get(Handles.gameChoice('tournaments')).tap();
    const mode = (id: string) => ui.get('tournament-mode-' + id);
    await mode(family).expect.visible();
    expect(await mode(family).attribute('aria-checked')).toBe('true');
    await mode('chess').expect.hidden();
    await mode(game).tap();
    expect(await mode(game).attribute('aria-checked')).toBe('true');
    expect(await mode(family).attribute('aria-checked')).toBe('false');

    await ui.get('tournament-create').tap();
    await ui.get('tournament-registration').expect.visible();
    await ui.get('tournament-leave').expect.visible();
    await mode(game).expect.hidden();
    const saved = await s.until(
      ({ harness }) => {
        const node = harness.roomNode;
        return node
          .listTopics()
          .flatMap((topic) =>
            TournamentsAttr.from(node.inspect(topic)?.committedState ?? {})
          );
      },
      { pred: (entries) => entries.length > 0 }
    );
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ game, seats, first: null, limit: null });
    expect(saved[0]?.players).toHaveLength(1);
  }, 120_000);
}
