import { expect, test } from 'bun:test';
import { openGameHistory } from '@libs/game-session-harness-ts/game-history-actions';
import {
  goBackInGame,
  openGameChoice,
} from '@libs/game-session-harness-ts/game-navigation';
import { establishGameSession } from '@libs/game-session-harness-ts/game-session-lineup';
import { gameSessionView } from '@libs/game-session-harness-ts/game-session-probe';
import {
  finishingSimulationExample,
  restoreSharedSimulationAt,
} from '@libs/game-session-harness-ts/simulation-fixtures';
import { actorUi } from '@libs/harness-ts/actor-ui';
import { selectedSetupMode } from '@libs/harness-ts/game-tiles';
import type { OpenHarness } from '@libs/harness-ts/open-harness';
import { LIGHT_CYCLES_DUEL_HARNESS_GAME } from '@libs/light-cycles-harness-ts/light-cycles-harness-game';
import { GamesRoomAttr } from '@libs/spaces-shared-ts/games';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import {
  openConformanceHarness,
  turnConformanceGameOf,
} from './conformance-world';

async function finishGame(s: OpenHarness, id: string) {
  if (id === 'quoridor') {
    const game = turnConformanceGameOf({ id }, 'history by mode');
    await s.apply(establishGameSession, id, {
      history: game.fixtures.firstSideVictory,
    });
  } else {
    const duel = finishingSimulationExample(LIGHT_CYCLES_DUEL_HARNESS_GAME);
    await s.apply(establishGameSession, id, {});
    await s.apply(restoreSharedSimulationAt, duel.initialPosition);
    await s.until((world) => gameSessionView(world, 'alice'), {
      pred: (view) => view.current?.status === 'completed',
    });
  }
}

function roomGames(s: OpenHarness) {
  return s.read(({ harness }) => {
    const node = harness.roomNode;
    return node.listTopics().flatMap((topic) => {
      const game = GamesRoomAttr.selected.from(
        node.inspect(topic)?.committedState ?? {}
      );
      return game ? [game] : [];
    });
  });
}

for (const { id, label, others, outside } of [
  {
    id: 'quoridor',
    label: 'Classic',
    others: [['quoridor-hill', 'King of the Hill']],
    outside: 'light-cycles',
  },
  {
    id: 'light-cycles',
    label: '2 players',
    others: [
      ['light-cycles-3', '3 players'],
      ['light-cycles-4', '4 players'],
    ],
    outside: 'quoridor',
  },
] as const) {
  test(id +
    ' keeps the room game when browsing another mode and going back', async () => {
    await using s = await openConformanceHarness();
    await finishGame(s, id);
    await s.apply(openGameHistory, 'alice');
    const ui = await s.read(actorUi, 'alice');
    const mode = (key: string) => ui.get('history-mode-' + key);
    const record = ui.get('game-history-record');
    await record.expect.visible();
    await mode(id).expect.text(label);
    await mode(outside).expect.hidden();
    expect(await roomGames(s)).toEqual([id]);
    for (const [key, name] of others) {
      await mode(key).expect.text(name);
      await mode(key).tap();
      await ui.get('game-history-empty').expect.visible();
      await record.expect.hidden();
      expect(await mode(key).attribute('aria-checked')).toBe('true');
      expect(await roomGames(s)).toEqual([id]);
      await mode(id).tap();
      await record.expect.visible();
    }
    await mode(others[0][0]).tap();
    await ui.get('game-history-empty').expect.visible();
    await s.apply(goBackInGame, 'alice');
    await ui.get(Handles.gameChoices).expect.visible();
    await s.apply(openGameChoice, 'alice', 'vs-human');
    await ui.get(Handles.gameModes).expect.visible();
    expect(await selectedSetupMode(ui, id)).toBe(true);
    expect(await roomGames(s)).toEqual([id]);
  }, 120_000);
}
