import { Handles } from '@product/test-ids-shared/handles';
import {
  actorUi,
  pollUntil,
  scenarioAction,
} from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { openGameSessionPlace } from './game-session-places';

const MOVES_PLACE_ROWS = [
  'game-session-all-moves',
  'play-bots-all-moves',
  'game-session-review-start',
];

export const reviewGameSessionMove = scenarioAction({
  name: 'reviewGameSessionMove',
  act: async (s, actor: string, ply: number) => {
    const ui = await actorUi(s, actor);
    const jump = ui.get('game-session-review-ply');
    if (
      !(await jump.isVisible()) &&
      !(await ui.get('game-result-close').isVisible()) &&
      !(await ui.get('game-session-review-start').isVisible()) &&
      (await ui.get('board-moves').isVisible())
    )
      await ui.get('board-moves').tap();
    if (!(await jump.isVisible())) {
      for (const row of MOVES_PLACE_ROWS)
        if (
          await openGameSessionPlace(s, actor, row, 'game-session-go-to-move')
        )
          break;
      if (await ui.get('companion-review-report').isVisible()) {
        await ui.key('escape');
        await ui.get('companion-review-report').expect.hidden();
      }
      await ui.get('game-session-go-to-move').tap();
    }
    await jump.clear();
    await jump.input(String(ply));
    await ui.get('game-session-review-seek').tap();
    if (!(await ui.get('game-session-error').isVisible()))
      await ui.key('escape');
  },
});

const HISTORY_FALLBACK_CONTROLS = [
  'game-session-commands',
  Handles.gameChoice('game-history'),
  Handles.gameChoice('history'),
] as const;

async function tapFirstVisibleControl(
  ui: Awaited<ReturnType<typeof actorUi>>,
  controls: readonly string[]
): Promise<boolean> {
  for (const id of controls) {
    if (!(await ui.get(id).isVisible())) continue;
    await ui.get(id).tap();
    return true;
  }
  return false;
}

async function boardMovesExpanded(
  ui: Awaited<ReturnType<typeof actorUi>>
): Promise<boolean> {
  const trigger = ui.get('board-moves');
  return (
    (await trigger.isVisible()) &&
    (await trigger.attribute('aria-expanded')) === 'true'
  );
}

export const openGameHistory = scenarioAction({
  name: 'openGameHistory',
  act: async (s, actor: string) => {
    const ui = await actorUi(s, actor);
    let triedMovesMenu = false;
    await pollUntil(
      s,
      async () => {
        if (await ui.get('game-history-statistics').isVisible()) return true;
        if (await ui.get('game-session-history-stats').isVisible())
          await ui.get('game-session-history-stats').tap();
        else if (await ui.get('game-result-close').isVisible())
          await ui.get('game-result-close').tap();
        else if (!triedMovesMenu && (await ui.get('board-moves').isVisible())) {
          triedMovesMenu = true;
          await ui.get('board-moves').tap();
        } else if (await boardMovesExpanded(ui)) await ui.key('escape');
        else if (!(await tapFirstVisibleControl(ui, HISTORY_FALLBACK_CONTROLS)))
          await ui.get(Handles.navBack).tap();
        return null;
      },
      { maxMs: 15_000, stepMs: 1, description: `${actor} opens the history` }
    );
  },
});

export async function gameHistoryStatistics(s: ProductHarness, actor: string) {
  const ui = await actorUi(s, actor);
  const stats = ui.get('game-history-statistics');
  return {
    wins: Number(await stats.attribute('data-wins')),
    losses: Number(await stats.attribute('data-losses')),
    draws: Number(await stats.attribute('data-draws')),
    record: (await ui.get('game-history-record').isVisible())
      ? ((await ui.get('game-history-record').text()) ?? '')
      : '',
  };
}
