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

async function pickGameAndBack(
  ctx: MeasureContext,
  gameId: string,
  suffix = ''
): Promise<void> {
  const { page } = ctx;
  const tag = suffix === '' ? gameId : `${gameId} ${suffix}`;
  await measureInteraction(ctx, {
    id: `space:pick-${tag}`,
    category: 'space-game-open',
    act: () => clickTestId(page, `game-menu-${gameId}`),
    waitReady: () => waitVisible(byTestId(page, 'game-choices')),
  });
  await measureInteraction(ctx, {
    id: `space:back-${tag}->games`,
    category: 'space-game-back',
    act: () => clickTestId(page, 'nav-back'),
    waitReady: () => waitVisible(byTestId(page, 'game-menu-chess')),
  });
}

async function runConnectFourBotMatchScenarios(
  ctx: MeasureContext
): Promise<void> {
  const { page } = ctx;
  await clickTestId(page, 'game-choice-vs-bot');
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
    id: 'game:c4-abort-confirm->preview',
    category: 'space-game-back',
    act: () => clickTestId(page, 'game-back-confirm'),
    waitReady: () =>
      page
        .locator(
          '[data-testid="game-choices"], [data-testid="game-session-resign-done"], [data-testid="game-session-cancel-done"], button:has-text("Start game")'
        )
        .locator('visible=true')
        .first()
        .waitFor({ state: 'visible', timeout: PERF_TIMEOUT_MS }),
  });
  const doneBtn = page
    .locator(
      '[data-testid="game-session-resign-done"], [data-testid="game-session-cancel-done"]'
    )
    .locator('visible=true')
    .first();
  if (await doneBtn.isVisible().catch(() => false)) {
    await doneBtn.click();
    await waitSettled(page, 2);
  }
  if (
    !(await byTestId(page, 'game-choices')
      .isVisible()
      .catch(() => false))
  ) {
    await clickTestId(page, 'nav-back');
    await waitVisible(byTestId(page, 'game-choices'));
  }
}

async function runConnectFourDeepScenarios(ctx: MeasureContext): Promise<void> {
  const { page } = ctx;
  await measureInteraction(ctx, {
    id: 'space:open-connect-four-deep',
    category: 'space-game-open',
    act: () => clickTestId(page, 'game-menu-connect-four'),
    waitReady: () => waitVisible(byTestId(page, 'game-choices')),
  });
  await measureInteraction(ctx, {
    id: 'game:c4->vs-bot-setup',
    category: 'space-game-open',
    act: () => clickTestId(page, 'game-choice-vs-bot'),
    waitReady: () =>
      waitVisible(page.getByText('Start game', { exact: true }).first()),
  });
  await measureInteraction(ctx, {
    id: 'game:back-c4-setup->preview',
    category: 'space-game-back',
    act: () => clickTestId(page, 'nav-back'),
    waitReady: () => waitVisible(byTestId(page, 'game-choices')),
  });
  await measureInteraction(ctx, {
    id: 'game:c4->how-to-play',
    category: 'space-game-open',
    act: () => clickTestId(page, 'game-choice-how-to-play'),
    waitReady: () => waitVisible(byTestId(page, 'nav-back')),
  });
  await measureInteraction(ctx, {
    id: 'game:back-c4-howto->preview',
    category: 'space-game-back',
    act: () => clickTestId(page, 'nav-back'),
    waitReady: () => waitVisible(byTestId(page, 'game-choices')),
  });
  await runConnectFourBotMatchScenarios(ctx);
  await measureInteraction(ctx, {
    id: 'space:back-c4-deep->games',
    category: 'space-game-back',
    act: () => clickTestId(page, 'nav-back'),
    waitReady: () => waitVisible(byTestId(page, 'game-menu-chess')),
  });
}

async function runChessDeepScenarios(ctx: MeasureContext): Promise<void> {
  const { page } = ctx;
  await measureInteraction(ctx, {
    id: 'space:open-chess-deep',
    category: 'space-game-open',
    act: () => clickTestId(page, 'game-menu-chess'),
    waitReady: () => waitVisible(byTestId(page, 'game-choices')),
  });
  await measureInteraction(ctx, {
    id: 'game:chess->vs-bot-setup',
    category: 'space-game-open',
    act: () => clickTestId(page, 'game-choice-vs-bot'),
    waitReady: () =>
      waitVisible(page.getByText('Start game', { exact: true }).first()),
  });
  await measureInteraction(ctx, {
    id: 'game:back-chess-setup->preview',
    category: 'space-game-back',
    act: () => clickTestId(page, 'nav-back'),
    waitReady: () => waitVisible(byTestId(page, 'game-choices')),
  });
  const studyBtn = byTestId(page, 'game-choice-study');
  if (await studyBtn.isVisible().catch(() => false)) {
    await measureInteraction(ctx, {
      id: 'game:chess->study',
      category: 'space-game-open',
      act: () => studyBtn.click(),
      waitReady: () => waitSettled(page, 3),
    });
    await measureInteraction(ctx, {
      id: 'game:back-chess-study->preview',
      category: 'space-game-back',
      act: () => clickTestId(page, 'nav-back'),
      waitReady: () => waitVisible(byTestId(page, 'game-choices')),
    });
  }
  await measureInteraction(ctx, {
    id: 'space:back-chess-deep->games',
    category: 'space-game-back',
    act: () => clickTestId(page, 'nav-back'),
    waitReady: () => waitVisible(byTestId(page, 'game-menu-chess')),
  });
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
    id: 'game:back-sokoban-puzzles->preview',
    category: 'space-game-back',
    act: () => clickTestId(page, 'nav-back'),
    waitReady: () => waitVisible(byTestId(page, 'game-choices')),
  });
  await measureInteraction(ctx, {
    id: 'space:back-sokoban-deep->games',
    category: 'space-game-back',
    act: () => clickTestId(page, 'nav-back'),
    waitReady: () => waitVisible(byTestId(page, 'game-menu-chess')),
  });
}

async function runSokobanAndQuickActionScenarios(
  ctx: MeasureContext
): Promise<void> {
  const { page } = ctx;
  const quickAction = page
    .getByText('Play Sokoban puzzles', { exact: true })
    .first();
  if (!(await quickAction.isVisible().catch(() => false))) return;
  await measureInteraction(ctx, {
    id: 'space:quick-action-sokoban',
    category: 'space-game-open',
    act: () => quickAction.click(),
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

async function visitGames({ page }: MeasureContext, visits: number) {
  for (let i = 0; i < visits; i++) {
    await clickTestId(
      page,
      i % 2 === 0 ? 'game-menu-chess' : 'game-menu-connect-four'
    );
    await waitVisible(byTestId(page, 'game-choices'));
    await clickTestId(page, 'nav-back');
    await waitVisible(byTestId(page, 'game-menu-chess'));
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
  await visitGames(ctx, 20);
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
    id: 'stress:space-game-back-forth-4x',
    category: 'stress',
    act: () => visitGames(ctx, 4),
    waitReady: () => waitVisible(byTestId(page, 'game-menu-chess')),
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
    waitReady: () => waitVisible(byTestId(page, 'game-menu-chess')),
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
      waitReady: () => waitVisible(byTestId(page, 'game-menu-chess')),
    });
  }
}

export async function runSpaceScenarios(ctx: MeasureContext) {
  const { page } = ctx;
  await measureInteraction(ctx, {
    id: 'space:new-space',
    category: 'space-enter',
    act: () => clickTestId(page, 'space-start'),
    waitReady: () => waitVisible(byTestId(page, 'game-menu-chess')),
  });
  await runSpaceSheetsScenarios(ctx);
  await pickGameAndBack(ctx, 'chess');
  await pickGameAndBack(ctx, 'connect-four');
  await pickGameAndBack(ctx, 'sokoban');
  await pickGameAndBack(ctx, 'word-tiles');
  await pickGameAndBack(ctx, 'chess', '(warm)');
  await runConnectFourDeepScenarios(ctx);
  await runChessDeepScenarios(ctx);
  await runSokobanAndQuickActionScenarios(ctx);
  await runSpaceStressAndResizeScenarios(ctx);
  const retention = await measureRetention(ctx);
  await runSpaceMinimizeAndReopenScenarios(ctx);
  return retention;
}
