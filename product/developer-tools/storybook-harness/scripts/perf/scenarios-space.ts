import type { Page } from '@playwright/test';
import {
  anyByTestId,
  byTestId,
  clickTestId,
  type MeasureContext,
  measureInteraction,
  PERF_TIMEOUT_MS,
  waitHidden,
  waitSettled,
  waitVisible,
} from './measure-step';

async function selectModeGame(page: Page, family: string): Promise<void> {
  const select = byTestId(page, 'space-game-select');
  await waitVisible(select);
  if ((await select.getAttribute('data-target')) === family) return;
  await select.click();
  await clickTestId(page, `space-game-option-${family}`);
  await page
    .locator(`[data-testid="space-game-select"][data-target="${family}"]`)
    .waitFor({ state: 'visible', timeout: PERF_TIMEOUT_MS });
}

async function runSpaceSettingsSheetScenario(
  ctx: MeasureContext
): Promise<void> {
  const { page } = ctx;
  const settingsBtn = byTestId(page, 'space-settings');
  if (!(await settingsBtn.isVisible().catch(() => false))) return;
  await measureInteraction(ctx, {
    id: 'sheet:space-settings-open',
    category: 'sheet',
    act: () => settingsBtn.click(),
    waitReady: () =>
      page
        .locator(
          '[data-testid="space-settings-name"], [data-testid="space-share-close"], [role="dialog"]'
        )
        .first()
        .waitFor({ state: 'visible', timeout: PERF_TIMEOUT_MS }),
  });
  await measureInteraction(ctx, {
    id: 'sheet:space-settings-close',
    category: 'sheet',
    act: async () => {
      const closeBtn = byTestId(page, 'space-share-close');
      if (await closeBtn.isVisible().catch(() => false)) {
        await closeBtn.click();
      } else {
        await page.keyboard.press('Escape');
      }
    },
    waitReady: () =>
      page
        .locator('[role="dialog"]')
        .first()
        .waitFor({ state: 'hidden', timeout: PERF_TIMEOUT_MS })
        .catch(() => waitSettled(page, 2)),
  });
}

async function runSpaceSheetsScenarios(ctx: MeasureContext): Promise<void> {
  const { page } = ctx;
  await measureInteraction(ctx, {
    id: 'sheet:space-people-open',
    category: 'sheet',
    act: () => clickTestId(page, 'space-members-button'),
    waitReady: () => waitVisible(byTestId(page, 'space-members-close')),
  });
  await measureInteraction(ctx, {
    id: 'sheet:space-people-close',
    category: 'sheet',
    act: () => clickTestId(page, 'space-members-close'),
    waitReady: () => waitHidden(anyByTestId(page, 'space-members-close')),
  });
  await clickTestId(page, 'space-members-button');
  await waitVisible(byTestId(page, 'space-activity-button'));
  await measureInteraction(ctx, {
    id: 'sheet:space-activity-open',
    category: 'sheet',
    act: () => clickTestId(page, 'space-activity-button'),
    waitReady: () => waitVisible(byTestId(page, 'space-activity-close')),
  });
  await measureInteraction(ctx, {
    id: 'sheet:space-activity-close',
    category: 'sheet',
    act: () => clickTestId(page, 'space-activity-close'),
    waitReady: () => waitHidden(anyByTestId(page, 'space-activity-close')),
  });
  await runSpaceSettingsSheetScenario(ctx);
}

async function openModeAndBack(
  ctx: MeasureContext,
  modeId: string,
  suffix = ''
): Promise<void> {
  const { page } = ctx;
  const tag = suffix === '' ? modeId : `${modeId} ${suffix}`;
  await measureInteraction(ctx, {
    id: `space:pick-${tag}`,
    category: 'space-game-open',
    act: () => clickTestId(page, `space-mode-${modeId}`),
    waitReady: () => waitVisible(byTestId(page, 'space-game-select')),
  });
  await measureInteraction(ctx, {
    id: `space:back-${tag}->modes`,
    category: 'space-game-back',
    act: () => clickTestId(page, 'nav-back'),
    waitReady: () => waitVisible(byTestId(page, 'space-modes')),
  });
}

async function runConnectFourBotMatchScenarios(
  ctx: MeasureContext
): Promise<void> {
  const { page } = ctx;
  await clickTestId(page, 'space-mode-vs-bot');
  await selectModeGame(page, 'connect-four');
  const startGame = page.getByText('Start game', { exact: true }).first();
  await waitVisible(startGame);
  await measureInteraction(ctx, {
    id: 'game:c4-start-bot-match',
    category: 'space-game-open',
    act: () => startGame.click(),
    waitReady: () => waitVisible(page.getByText('4', { exact: true }).first()),
  });
  await measureInteraction(ctx, {
    id: 'game:c4-drop-disc',
    category: 'game-action',
    act: () => page.getByText('4', { exact: true }).first().click(),
    waitReady: () => waitSettled(page, 2),
  });
  await measureInteraction(ctx, {
    id: 'game:c4-board-back-open-confirm',
    category: 'sheet',
    act: () => clickTestId(page, 'nav-back'),
    waitReady: () => waitVisible(byTestId(page, 'game-back-confirm')),
  });
  await measureInteraction(ctx, {
    id: 'game:c4-abort-confirm->setup',
    category: 'space-game-back',
    act: () => clickTestId(page, 'game-back-confirm'),
    waitReady: () =>
      page
        .locator('[data-testid="space-modes"], button:has-text("Start game")')
        .locator('visible=true')
        .first()
        .waitFor({ state: 'visible', timeout: PERF_TIMEOUT_MS }),
  });
  if (
    !(await byTestId(page, 'space-modes')
      .isVisible()
      .catch(() => false))
  ) {
    await clickTestId(page, 'nav-back');
    await waitVisible(byTestId(page, 'space-modes'));
  }
}

async function runConnectFourDeepScenarios(ctx: MeasureContext): Promise<void> {
  const { page } = ctx;
  await measureInteraction(ctx, {
    id: 'game:c4->vs-bot-setup',
    category: 'space-game-open',
    act: async () => {
      await clickTestId(page, 'space-mode-vs-bot');
      await selectModeGame(page, 'connect-four');
    },
    waitReady: () =>
      waitVisible(page.getByText('Start game', { exact: true }).first()),
  });
  await measureInteraction(ctx, {
    id: 'game:back-c4-setup->modes',
    category: 'space-game-back',
    act: () => clickTestId(page, 'nav-back'),
    waitReady: () => waitVisible(byTestId(page, 'space-modes')),
  });
  await measureInteraction(ctx, {
    id: 'game:c4->how-to-play',
    category: 'space-game-open',
    act: async () => {
      await clickTestId(page, 'space-mode-classroom');
      await selectModeGame(page, 'connect-four');
    },
    waitReady: () => waitVisible(byTestId(page, 'nav-back')),
  });
  await measureInteraction(ctx, {
    id: 'game:back-c4-howto->modes',
    category: 'space-game-back',
    act: () => clickTestId(page, 'nav-back'),
    waitReady: () => waitVisible(byTestId(page, 'space-modes')),
  });
  await runConnectFourBotMatchScenarios(ctx);
}

async function runChessDeepScenarios(ctx: MeasureContext): Promise<void> {
  const { page } = ctx;
  await measureInteraction(ctx, {
    id: 'game:chess->vs-bot-setup',
    category: 'space-game-open',
    act: async () => {
      await clickTestId(page, 'space-mode-vs-bot');
      await selectModeGame(page, 'chess');
    },
    waitReady: () =>
      waitVisible(page.getByText('Start game', { exact: true }).first()),
  });
  await measureInteraction(ctx, {
    id: 'game:back-chess-setup->modes',
    category: 'space-game-back',
    act: () => clickTestId(page, 'nav-back'),
    waitReady: () => waitVisible(byTestId(page, 'space-modes')),
  });
  const studyBtn = byTestId(page, 'space-mode-study');
  if (await studyBtn.isVisible().catch(() => false)) {
    await measureInteraction(ctx, {
      id: 'game:chess->study',
      category: 'space-game-open',
      act: () => studyBtn.click(),
      waitReady: () => waitSettled(page, 3),
    });
    await measureInteraction(ctx, {
      id: 'game:back-chess-study->modes',
      category: 'space-game-back',
      act: () => clickTestId(page, 'nav-back'),
      waitReady: () => waitVisible(byTestId(page, 'space-modes')),
    });
  }
}

async function runSokobanBackWalkthrough(ctx: MeasureContext): Promise<void> {
  const { page } = ctx;
  await measureInteraction(ctx, {
    id: 'game:back-sokoban-puzzle->pack',
    category: 'space-game-back',
    act: () => clickTestId(page, 'nav-back'),
    waitReady: () => waitVisible(page.getByText('First push').first()),
  });
  await measureInteraction(ctx, {
    id: 'game:back-sokoban-pack->puzzles',
    category: 'space-game-back',
    act: () => clickTestId(page, 'nav-back'),
    waitReady: () =>
      waitVisible(page.getByText('Warehouse basics', { exact: true }).first()),
  });
  await measureInteraction(ctx, {
    id: 'space:back-sokoban-puzzles->modes',
    category: 'space-game-back',
    act: () => clickTestId(page, 'nav-back'),
    waitReady: () => waitVisible(byTestId(page, 'space-modes')),
  });
}

async function runSokobanScenarios(ctx: MeasureContext): Promise<void> {
  const { page } = ctx;
  const packsTile = byTestId(page, 'space-mode-puzzle-library');
  if (!(await packsTile.isVisible().catch(() => false))) return;
  await measureInteraction(ctx, {
    id: 'space:open-sokoban-packs',
    category: 'space-game-open',
    act: async () => {
      await packsTile.click();
      await selectModeGame(page, 'sokoban');
    },
    waitReady: () =>
      waitVisible(page.getByText('Warehouse basics', { exact: true }).first()),
  });
  await measureInteraction(ctx, {
    id: 'game:sokoban-open-pack',
    category: 'space-game-open',
    act: () =>
      page.getByText('Warehouse basics', { exact: true }).first().click(),
    waitReady: () =>
      waitVisible(page.getByText('Play First push', { exact: true }).first()),
  });
  await measureInteraction(ctx, {
    id: 'game:sokoban-open-puzzle',
    category: 'space-game-open',
    act: () =>
      page.getByText('Play First push', { exact: true }).first().click(),
    waitReady: () => waitVisible(page.getByText(/0 moves, 0 pushes/).first()),
  });
  await measureInteraction(ctx, {
    id: 'game:sokoban-move-key',
    category: 'game-action',
    act: () => page.keyboard.press('ArrowRight'),
    waitReady: () => waitVisible(page.getByText(/1 move, 0 pushes/).first()),
  });
  await runSokobanBackWalkthrough(ctx);
}

async function visitModes({ page }: MeasureContext, visits: number) {
  for (let i = 0; i < visits; i++) {
    await clickTestId(
      page,
      i % 2 === 0 ? 'space-mode-vs-bot' : 'space-mode-classroom'
    );
    await waitVisible(byTestId(page, 'space-game-select'));
    await clickTestId(page, 'nav-back');
    await waitVisible(byTestId(page, 'space-modes'));
  }
}

async function retained({ page, cdp }: MeasureContext) {
  await waitSettled(page, 6);
  await cdp.send('HeapProfiler.collectGarbage');
  const { usedSize } = await cdp.send('Runtime.getHeapUsage');
  const { nodes } = await cdp.send('Memory.getDOMCounters');
  return { bytes: usedSize, nodes };
}

async function measureRetention(ctx: MeasureContext) {
  const before = await retained(ctx);
  await visitModes(ctx, 20);
  const after = await retained(ctx);
  return {
    bytes: after.bytes - before.bytes,
    nodes: after.nodes - before.nodes,
  };
}

async function runSpaceStressAndResizeScenarios(
  ctx: MeasureContext
): Promise<void> {
  const { page } = ctx;
  await measureInteraction(ctx, {
    id: 'stress:space-mode-back-forth-4x',
    category: 'stress',
    act: () => visitModes(ctx, 4),
    waitReady: () => waitVisible(byTestId(page, 'space-modes')),
  });
  const initialSize = page.viewportSize() ?? { width: 390, height: 844 };
  await measureInteraction(ctx, {
    id: 'resize:space-home-viewports',
    category: 'resize',
    act: async () => {
      for (const size of [
        { width: 844, height: 390 },
        { width: 1440, height: 900 },
        initialSize,
      ]) {
        await page.setViewportSize(size);
        await waitSettled(page, 2);
      }
    },
    waitReady: () => waitVisible(byTestId(page, 'space-modes')),
  });
}

async function runSpaceMinimizeAndReopenScenarios(
  ctx: MeasureContext
): Promise<void> {
  const { page } = ctx;
  await measureInteraction(ctx, {
    id: 'space:minimize-to-lobby',
    category: 'nav-back',
    act: async () => {
      const closeBtn = byTestId(page, 'space-close');
      if (await closeBtn.isVisible().catch(() => false)) {
        await closeBtn.click();
      } else {
        await clickTestId(page, 'space-back-to-spaces');
      }
    },
    waitReady: () => waitVisible(byTestId(page, 'space-start')),
  });
  const miniplayer = page
    .locator('[data-testid^="space-miniplayer-open-"] >> visible=true')
    .first();
  if (await miniplayer.isVisible().catch(() => false)) {
    await measureInteraction(ctx, {
      id: 'space:reopen-from-miniplayer',
      category: 'space-enter',
      act: () => miniplayer.click(),
      waitReady: () => waitVisible(byTestId(page, 'space-modes')),
    });
  }
}

export async function runSpaceScenarios(ctx: MeasureContext) {
  const { page } = ctx;
  await measureInteraction(ctx, {
    id: 'space:new-space',
    category: 'space-enter',
    act: () => clickTestId(page, 'space-start'),
    waitReady: () => waitVisible(byTestId(page, 'space-modes')),
  });
  await runSpaceSheetsScenarios(ctx);
  await openModeAndBack(ctx, 'vs-bot');
  await openModeAndBack(ctx, 'vs-human');
  await openModeAndBack(ctx, 'puzzle-library');
  await openModeAndBack(ctx, 'classroom');
  await openModeAndBack(ctx, 'vs-bot', '(warm)');
  await runConnectFourDeepScenarios(ctx);
  await runChessDeepScenarios(ctx);
  await runSokobanScenarios(ctx);
  await runSpaceStressAndResizeScenarios(ctx);
  const retention = await measureRetention(ctx);
  await runSpaceMinimizeAndReopenScenarios(ctx);
  return retention;
}
