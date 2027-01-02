import { expect } from 'bun:test';
import { stepsFor } from '@platform/gherkin-shared/registry';
import sql from '@platform/sql-shared/sql';
import { personalApiPath } from '@product/app-root-client/personal-request';
import {
  expectGameSessionBotReply,
  expectGameSessionReady,
  playGameSessionE4,
} from '@product/app-shell-harness/game-session-journey';
import { withBoardMoves } from '@product/app-shell-harness/game-session-move-list';
import {
  expectVisible,
  hostSpace,
  JOURNEY_WAIT_MS,
  tap,
} from '@product/app-shell-harness/journey-gestures';
import type {
  JourneyDriver,
  JourneyWorld,
} from '@product/app-shell-harness/journey-types';
import { selectSpaceGameInMode } from '@product/app-shell-harness/space-mode-gestures';
import { recalledText } from '@product/friends-harness/recalled-values';
import { startJourneyAttempt } from '@product/game-puzzle-harness/content-journey-playing';
import {
  observeSokobanJourneyCounts,
  pushSokobanJourneyRight,
} from '@product/sokoban-harness/sokoban-journey-board';
import { readSpaceLink } from '@product/spaces-harness/spaces-ui-reads';
import { Handles } from '@product/test-ids-shared/handles';
import { actorLocalSql } from '@product/test-world-harness/identity';
import { connectionDiagnostics } from '@product/test-world-harness/network-notices';
import { cutConnection } from '@product/test-world-harness/platform';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';

type World = HarnessWorld & JourneyWorld;
const { Given, When, Then } = stepsFor<World>();
const bot = Handles.spaceMode('vs-bot');
const puzzles = Handles.spaceMode('puzzle-library');
const timeoutMs = JOURNEY_WAIT_MS;

Given('Alice has started a space as a connected guest', async (w) => {
  await w.journey.open('anonymous');
  await w.journey.act('hostOnline', hostSpace);
  await expectConnected(w);
});

Given('Alice starts her first space before ever connecting', async (w) => {
  expect(await w.s.read((s) => s.actors.has('alice'))).toBe(false);
  await cutConnection(w, 'alice');
  await w.journey.open('anonymous');
  await w.journey.act('hostWithoutService', hostSpace);
  await expectDisconnected(w);
});

When('Alice chooses Solve with friends in Sokoban', async (w) => {
  await w.journey.act('chooseSharedPuzzle', async (ui) => {
    await tap(ui, puzzles);
    await selectSpaceGameInMode(ui, 'sokoban');
    await tap(ui, 'content-bundled-room-puzzles');
  });
});

Then('Alice can play on the shared puzzle board', async (w) => {
  await w.journey.act('observeSharedPuzzle', async (ui) => {
    await expectVisible(ui, 'room-puzzles');
    await ui.get('content-play-packs').expect.hidden();
  });
});

async function shortcuts(ui: JourneyDriver) {
  await expectVisible(ui, bot);
  await expectVisible(ui, puzzles);
  const words = await ui.get(Handles.spaceModes).text();
  expect(await ui.get(bot).text()).toMatch(/Play a bot/);
  expect(await ui.get(puzzles).text()).toMatch(/Puzzle Packs/);
  expect(words).not.toMatch(/matchmaking|offline|connect to/i);
  return words;
}

Given('Alice remembers her solo shortcuts', async (w) => {
  w.memo.set('connected', !(await isCutOff(w)));
  await w.journey.act('rememberShortcuts', async (ui) => {
    w.memo.set('shortcuts', await shortcuts(ui));
  });
});

Then('Alice sees the same solo shortcuts in the same order', async (w) => {
  await w.journey.elapse(5000);
  if (w.memo.get('connected')) await expectDisconnected(w);
  else await expectConnected(w);
  await w.journey.act('compareShortcuts', async (ui) => {
    expect(await shortcuts(ui)).toBe(recalledText(w, 'shortcuts'));
  });
});

Then("Alice's device is still disconnected", expectDisconnected);
async function expectConnected(w: World) {
  await w.s.until(
    async (s) => {
      const { sync } = await connectionDiagnostics(s, 'alice');
      if (sync?.connection === 'idle') return sync.online;
      return sync?.connection === 'connected' && sync.hasSynced;
    },
    { maxMs: 15000 }
  );
}

function isCutOff(w: World): Promise<boolean> {
  return w.s.read(
    (s) =>
      s.actors.get('alice')?.network.isOffline() === true ||
      s.session.network.partitions().some((pair) => pair.includes('alice'))
  );
}

async function expectDisconnected(w: World) {
  expect(await isCutOff(w)).toBe(true);
}

When('Alice starts Chess from the bot shortcut and plays e4', playChess);
async function playChess(w: World) {
  await w.journey.act('playChessShortcut', async (ui) => {
    await tap(ui, bot);
    await selectSpaceGameInMode(ui, 'chess');
    await ui.get('game-session-board').wait('visible', {
      timeoutMs,
      visibleOr: ['game-session-start'],
    });
    if (await ui.get('game-session-start').isVisible())
      await tap(ui, 'game-session-start');
    await expectGameSessionReady(ui);
    await playGameSessionE4(ui);
  });
}

Then('the bot answers e4 legally and gives Alice the turn', rememberReply);
async function rememberReply(w: World) {
  await w.journey.act('rememberReply', async (ui) => {
    await expectGameSessionBotReply(ui);
    w.memo.set(
      'reply',
      await withBoardMoves(ui, () =>
        ui.get('game-session-review-move-2').text()
      )
    );
  });
}

Then('Alice has exactly the same two moves and the turn', async (w) => {
  await w.journey.elapse(5000);
  await w.journey.act('compareReply', async (ui) => {
    await expectGameSessionBotReply(ui);
    await withBoardMoves(ui, async () => {
      expect(await ui.get('game-session-review-move-2').text()).toBe(
        recalledText(w, 'reply')
      );
      await ui.get('game-session-review-move-3').expect.hidden();
    });
  });
});

Then('Alice can play without a connection warning', async (w) => {
  await w.journey.elapse(5000);
  await w.journey.act('checkPlayableBoard', async (ui) => {
    await expectGameSessionReady(ui);
    await ui.get('game-session-connection-needed').expect.hidden();
    await ui.get('space-device-notice').expect.hidden();
  });
});

When(
  'Alice opens Warehouse basics from the Sokoban shortcut and steps right',
  stepRight
);
async function expectEmptyCatalog(w: World, game: string) {
  const catalog = await w.s.read((s) =>
    actorLocalSql(s, 'alice')?.query(
      sql<{
        id: string;
      }>`SELECT id FROM puzzle_content_revisions WHERE game_id = ${game}`
    )
  );
  expect(catalog).toEqual([]);
}
async function stepRight(w: World) {
  await expectEmptyCatalog(w, 'sokoban');
  await w.journey.act('openStarter', async (ui) => {
    const device = { ui, timeoutMs };
    await tap(ui, puzzles);
    await selectSpaceGameInMode(ui, 'sokoban');
    await tap(ui, 'content-bundled-bundled:sokoban:sokoban-starter');
    await tap(ui, 'content-pack-next');
    w.memo.set('attempt', await startJourneyAttempt(device));
    await pushSokobanJourneyRight(device);
    await observeSokobanJourneyCounts(device, 1, 0);
  });
}

Then(
  'Alice is on the same attempt with one move and no pushes',
  observeAttempt
);
async function observeAttempt(w: World) {
  await w.journey.act('checkAttempt', async (ui) => {
    await observeSokobanJourneyCounts({ ui, timeoutMs }, 1, 0);
    expect(await ui.get('content-attempt').attribute('data-attemptid')).toBe(
      recalledText(w, 'attempt')
    );
  });
}

When('Alice pushes the crate right onto the goal', async (w) => {
  await w.journey.act('solveStarter', async (ui) => {
    await ui.get('sokoban-board').key('arrowRight');
  });
});

Then('Alice can advance to the second puzzle', async (w) => {
  await w.journey.act('advanceStarter', async (ui) => {
    await expectVisible(ui, 'puzzle-solved');
    await tap(ui, 'content-board-next-puzzle');
    await ui.get('puzzle-solved').expect.hidden({ timeoutMs });
    await observeSokobanJourneyCounts({ ui, timeoutMs }, 0, 0);
    expect(
      await ui.get('content-attempt').attribute('data-sourceid')
    ).toContain('bundled:sokoban:sokoban-starter-2:');
    expect(
      await ui.get('content-attempt').attribute('data-attemptid')
    ).not.toBe(recalledText(w, 'attempt'));
  });
});

Given('Alice has played e4 and received a legal bot reply', async (w) => {
  await playChess(w);
  await rememberReply(w);
});

Given(
  'Alice has saved one step in Warehouse basics and reopened the app',
  async (w) => {
    await stepRight(w);
    await w.journey.reopen();
    await observeAttempt(w);
    await expectDisconnected(w);
    const query = positions(recalledText(w, 'attempt'));
    const local = await w.s.read((s) =>
      actorLocalSql(s, 'alice')?.query(query)
    );
    expect(local).toHaveLength(2);
    expect(local?.[1]?.parent_id).toBe(local?.[0]?.id);
    w.memo.set('positions', local);
    expect(
      await w.s.read((s) => s.harness.serverSql.sqlClient.query(query))
    ).toEqual([]);
  }
);

function positions(attempt: string) {
  return sql<{
    id: string;
    parent_id: string | null;
    history: string;
  }>`SELECT id, parent_id, history FROM puzzle_content_positions
     WHERE attempt_id = ${attempt} AND deleted_at IS NULL
     ORDER BY CASE WHEN parent_id IS NULL THEN 0 ELSE 1 END, id`;
}

Then('nothing about Alice has left her device', async (w) => {
  await w.journey.elapse(5000);
  const sent = await w.s.read(({ harness }) =>
    harness.loadBalancer
      .inspect()
      .recentRoutes.filter(({ from }) => from === 'alice')
      .map(({ path }) => personalApiPath(path))
      .filter((path) => path !== null)
  );
  expect(sent).toEqual([]);
});

When('Alice takes the link to her space', async (w) => {
  expect(await w.s.read(readSpaceLink, 'alice')).not.toBeNull();
});

Then("Alice's saved step is shared once", async (w) => {
  const query = positions(recalledText(w, 'attempt'));
  await w.s.until((s) => s.harness.serverSql.sqlClient.query(query), {
    pred: (rows) => rows.length >= 2,
    maxMs: 15000,
  });
  await w.journey.elapse(5000);
  const shared = await w.s.read((s) =>
    s.harness.serverSql.sqlClient.query(query)
  );
  expect(w.memo.get('positions')).toEqual(shared);
});

const packs = [
  {
    title: 'Crossroads',
    game: 'numberlink',
    pack: 'numberlink-crossroads',
    puzzle: 'The courtyard',
    first: 'numberlink-crossroads-01',
    control: 'numberlink-board',
  },
  {
    title: 'Three-rack relay',
    game: 'word-tiles',
    pack: 'three-rack-relay',
    puzzle: 'Leave a hook',
    first: 'relay-hooks',
    control: 'word-tiles-puzzle-rack',
  },
];

When(
  'Alice chooses the first puzzle from {string}',
  async (w, title: string) => {
    const pack = packs.find((item) => item.title === title);
    if (!pack) throw new Error('Unknown pack ' + title);
    await expectEmptyCatalog(w, pack.game);
    w.memo.set('pack', title);
    await w.journey.act('openNewPack', async (ui) => {
      await tap(ui, puzzles);
      await selectSpaceGameInMode(ui, pack.game);
      const item = 'content-bundled-bundled:' + pack.game + ':' + pack.pack;
      await ui.get(item).expect.text(title, { exact: false, timeoutMs });
      await tap(ui, item);
      await ui
        .get('content-pack-next')
        .expect.text(pack.puzzle, { exact: false, timeoutMs });
      await tap(ui, 'content-pack-next');
      await startJourneyAttempt({ ui, timeoutMs });
    });
  }
);

Then('Alice can play {string} from that pack', async (w, puzzle: string) => {
  const pack = packs.find((item) => item.title === recalledText(w, 'pack'));
  if (!pack) throw new Error('Missing pack');
  expect(pack.puzzle).toBe(puzzle);
  await w.journey.act('checkPuzzleControls', async (ui) => {
    await expectVisible(ui, pack.control);
    expect(
      await ui.get('content-attempt').attribute('data-sourceid')
    ).toContain('bundled:' + pack.game + ':' + pack.first + ':');
    expect(await ui.get('content-attempt').text()).toContain(puzzle);
  });
});
