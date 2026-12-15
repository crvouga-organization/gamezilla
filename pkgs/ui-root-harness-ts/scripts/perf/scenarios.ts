import type { Locator, Page } from '@playwright/test';
import {
  type MeasureContext,
  measureColdLaunch,
  measureInteraction,
  waitSettled,
} from './measure-step';

const TIMEOUT_MS = 12_000;

function byTestId(page: Page, id: string): Locator {
  return page.locator(`[data-testid="${id}"] >> visible=true`).first();
}

function anyByTestId(page: Page, id: string): Locator {
  return page.locator(`[data-testid="${id}"]`).first();
}

async function waitVisible(locator: Locator): Promise<void> {
  await locator.waitFor({ state: 'visible', timeout: TIMEOUT_MS });
}

async function waitHidden(locator: Locator): Promise<void> {
  await locator.waitFor({ state: 'hidden', timeout: TIMEOUT_MS });
}

async function clickTestId(page: Page, id: string): Promise<void> {
  const target = byTestId(page, id);
  await waitVisible(target);
  await target.click();
}

async function runTabScenarios(ctx: MeasureContext): Promise<void> {
  const { page } = ctx;
  await measureInteraction(
    ctx,
    'tab:spaces->search (cold)',
    'tab-cold',
    () => clickTestId(page, 'tab-search'),
    () => waitVisible(byTestId(page, 'search-input'))
  );
  await measureInteraction(
    ctx,
    'input:search-type',
    'game-action',
    async () => {
      const input = byTestId(page, 'search-input').locator('input').first();
      await input.click();
      await input.fill('alice');
    },
    () => waitSettled(page, 2)
  );
  await measureInteraction(
    ctx,
    'tab:search->notifications (cold)',
    'tab-cold',
    () => clickTestId(page, 'tab-notifications'),
    () =>
      page
        .locator(
          '[data-testid="notifications-filter-all"], [data-testid="permission-denial"], [role="heading"]:has-text("Notifications"), h1:has-text("Notifications")'
        )
        .first()
        .waitFor({ state: 'visible', timeout: TIMEOUT_MS })
  );
  await measureInteraction(
    ctx,
    'tab:notifications->profile (cold)',
    'tab-cold',
    () => clickTestId(page, 'tab-profile'),
    () => waitVisible(byTestId(page, 'profile-display-username'))
  );
  await measureInteraction(
    ctx,
    'tab:profile->spaces (return)',
    'tab-warm',
    () => clickTestId(page, 'tab-spaces'),
    () => waitVisible(byTestId(page, 'space-start'))
  );
  await measureInteraction(
    ctx,
    'tab:spaces->search (warm)',
    'tab-warm',
    () => clickTestId(page, 'tab-search'),
    () => waitVisible(byTestId(page, 'search-input'))
  );
  await measureInteraction(
    ctx,
    'tab:search->profile (warm)',
    'tab-warm',
    () => clickTestId(page, 'tab-profile'),
    () => waitVisible(byTestId(page, 'profile-display-username'))
  );
}

async function runProfileAndSettingsScenarios(
  ctx: MeasureContext
): Promise<void> {
  const { page } = ctx;
  await measureInteraction(
    ctx,
    'nav:profile->edit',
    'nav-forward',
    () => clickTestId(page, 'profile-edit'),
    () => waitVisible(byTestId(page, 'profile-edit-username'))
  );
  await measureInteraction(
    ctx,
    'nav:profile-edit->avatar',
    'nav-forward',
    () => clickTestId(page, 'profile-edit-avatar'),
    () => waitVisible(byTestId(page, 'profile-avatar-save'))
  );
  await measureInteraction(
    ctx,
    'back:avatar->profile-edit',
    'nav-back',
    () => clickTestId(page, 'nav-back'),
    () => waitVisible(byTestId(page, 'profile-edit-username'))
  );
  await measureInteraction(
    ctx,
    'back:profile-edit->profile',
    'nav-back',
    () => clickTestId(page, 'nav-back'),
    () => waitVisible(byTestId(page, 'profile-display-username'))
  );

  await measureInteraction(
    ctx,
    'menu:open-account-menu',
    'sheet',
    () => clickTestId(page, 'status-current-user'),
    () => waitVisible(byTestId(page, 'global-menu-settings'))
  );
  await measureInteraction(
    ctx,
    'nav:account-menu->more',
    'nav-forward',
    () => clickTestId(page, 'global-menu-settings'),
    () => waitVisible(byTestId(page, 'settings-about'))
  );
  await measureInteraction(
    ctx,
    'nav:more->account',
    'nav-forward',
    () => clickTestId(page, 'settings-account'),
    () =>
      page
        .locator(
          '[data-testid="account-sign-in"], [data-testid="account-devices"], [data-testid="account-sign-out"]'
        )
        .locator('visible=true')
        .first()
        .waitFor({ state: 'visible', timeout: TIMEOUT_MS })
  );
  await measureInteraction(
    ctx,
    'back:account->more',
    'nav-back',
    () => clickTestId(page, 'nav-back'),
    () => waitVisible(byTestId(page, 'settings-about'))
  );
  await measureInteraction(
    ctx,
    'nav:more->about',
    'nav-forward',
    () => clickTestId(page, 'settings-about'),
    () => waitVisible(byTestId(page, 'about-version'))
  );
  await measureInteraction(
    ctx,
    'back:about->more',
    'nav-back',
    () => clickTestId(page, 'nav-back'),
    () => waitVisible(byTestId(page, 'settings-about'))
  );
  await measureInteraction(
    ctx,
    'back:more->profile',
    'nav-back',
    () => clickTestId(page, 'nav-back'),
    () => waitVisible(byTestId(page, 'profile-display-username'))
  );
  await measureInteraction(
    ctx,
    'tab:profile->spaces (post-settings)',
    'tab-warm',
    () => clickTestId(page, 'tab-spaces'),
    () => waitVisible(byTestId(page, 'space-start'))
  );
}

async function runSpaceSheetsScenarios(ctx: MeasureContext): Promise<void> {
  const { page } = ctx;
  await measureInteraction(
    ctx,
    'sheet:space-people-open',
    'sheet',
    () => clickTestId(page, 'space-members-button'),
    () => waitVisible(byTestId(page, 'space-members-close'))
  );
  await measureInteraction(
    ctx,
    'sheet:space-people-close',
    'sheet',
    () => clickTestId(page, 'space-members-close'),
    () => waitHidden(anyByTestId(page, 'space-members-close'))
  );
  await measureInteraction(
    ctx,
    'sheet:space-activity-open',
    'sheet',
    () => clickTestId(page, 'space-activity-button'),
    () => waitVisible(byTestId(page, 'space-activity-close'))
  );
  await measureInteraction(
    ctx,
    'sheet:space-activity-close',
    'sheet',
    () => clickTestId(page, 'space-activity-close'),
    () => waitHidden(anyByTestId(page, 'space-activity-close'))
  );
  const settingsBtn = byTestId(page, 'space-settings');
  if (await settingsBtn.isVisible().catch(() => false)) {
    await measureInteraction(
      ctx,
      'sheet:space-settings-open',
      'sheet',
      () => settingsBtn.click(),
      () =>
        page
          .locator('[data-testid="space-settings-name"], [data-testid="space-share-close"], [role="dialog"]')
          .first()
          .waitFor({ state: 'visible', timeout: TIMEOUT_MS })
    );
    await measureInteraction(
      ctx,
      'sheet:space-settings-close',
      'sheet',
      async () => {
        const closeBtn = byTestId(page, 'space-share-close');
        if (await closeBtn.isVisible().catch(() => false)) {
          await closeBtn.click();
        } else {
          await page.keyboard.press('Escape');
        }
      },
      () =>
        page
          .locator('[role="dialog"]')
          .first()
          .waitFor({ state: 'hidden', timeout: TIMEOUT_MS })
          .catch(() => waitSettled(page, 2))
    );
  }
}

async function pickGameAndBack(
  ctx: MeasureContext,
  gameId: string,
  suffix = ''
): Promise<void> {
  const { page } = ctx;
  const tag = suffix === '' ? gameId : `${gameId} ${suffix}`;
  await measureInteraction(
    ctx,
    `space:pick-${tag}`,
    'space-game-open',
    () => clickTestId(page, `game-menu-${gameId}`),
    () => waitVisible(byTestId(page, 'game-choices'))
  );
  await measureInteraction(
    ctx,
    `space:back-${tag}->games`,
    'space-game-back',
    () => clickTestId(page, 'nav-back'),
    () => waitVisible(byTestId(page, 'game-menu-chess'))
  );
}

async function runConnectFourDeepScenarios(ctx: MeasureContext): Promise<void> {
  const { page } = ctx;
  await measureInteraction(
    ctx,
    'space:open-connect-four-deep',
    'space-game-open',
    () => clickTestId(page, 'game-menu-connect-four'),
    () => waitVisible(byTestId(page, 'game-choices'))
  );
  await measureInteraction(
    ctx,
    'game:c4->vs-bot-setup',
    'space-game-open',
    () => clickTestId(page, 'game-choice-vs-bot'),
    () => waitVisible(page.getByText('Start game', { exact: true }).first())
  );
  await measureInteraction(
    ctx,
    'game:back-c4-setup->preview',
    'space-game-back',
    () => clickTestId(page, 'nav-back'),
    () => waitVisible(byTestId(page, 'game-choices'))
  );
  await measureInteraction(
    ctx,
    'game:c4->how-to-play',
    'space-game-open',
    () => clickTestId(page, 'game-choice-how-to-play'),
    () => waitVisible(byTestId(page, 'nav-back'))
  );
  await measureInteraction(
    ctx,
    'game:back-c4-howto->preview',
    'space-game-back',
    () => clickTestId(page, 'nav-back'),
    () => waitVisible(byTestId(page, 'game-choices'))
  );

  // Start an actual bot game, drop a disc, and press Back -> Confirm -> Preview
  await clickTestId(page, 'game-choice-vs-bot');
  const startGame = page.getByText('Start game', { exact: true }).first();
  await waitVisible(startGame);
  await measureInteraction(
    ctx,
    'game:c4-start-bot-match',
    'space-game-open',
    () => startGame.click(),
    () => waitVisible(page.getByText('4', { exact: true }).first())
  );
  await measureInteraction(
    ctx,
    'game:c4-drop-disc',
    'game-action',
    () => page.getByText('4', { exact: true }).first().click(),
    () => waitSettled(page, 2)
  );
  await measureInteraction(
    ctx,
    'game:c4-board-back-open-confirm',
    'sheet',
    () => clickTestId(page, 'nav-back'),
    () => waitVisible(byTestId(page, 'game-back-confirm'))
  );
  await measureInteraction(
    ctx,
    'game:c4-abort-confirm->preview',
    'space-game-back',
    () => clickTestId(page, 'game-back-confirm'),
    () =>
      page
        .locator(
          '[data-testid="game-choices"], [data-testid="game-session-resign-done"], [data-testid="game-session-cancel-done"], button:has-text("Start game")'
        )
        .locator('visible=true')
        .first()
        .waitFor({ state: 'visible', timeout: TIMEOUT_MS })
  );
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
  if (!(await byTestId(page, 'game-choices').isVisible().catch(() => false))) {
    await clickTestId(page, 'nav-back');
    await waitVisible(byTestId(page, 'game-choices'));
  }
  await measureInteraction(
    ctx,
    'space:back-c4-deep->games',
    'space-game-back',
    () => clickTestId(page, 'nav-back'),
    () => waitVisible(byTestId(page, 'game-menu-chess'))
  );
}

async function runChessDeepScenarios(ctx: MeasureContext): Promise<void> {
  const { page } = ctx;
  await measureInteraction(
    ctx,
    'space:open-chess-deep',
    'space-game-open',
    () => clickTestId(page, 'game-menu-chess'),
    () => waitVisible(byTestId(page, 'game-choices'))
  );
  await measureInteraction(
    ctx,
    'game:chess->vs-bot-setup',
    'space-game-open',
    () => clickTestId(page, 'game-choice-vs-bot'),
    () => waitVisible(page.getByText('Start game', { exact: true }).first())
  );
  await measureInteraction(
    ctx,
    'game:back-chess-setup->preview',
    'space-game-back',
    () => clickTestId(page, 'nav-back'),
    () => waitVisible(byTestId(page, 'game-choices'))
  );
  const studyBtn = byTestId(page, 'game-choice-study');
  if (await studyBtn.isVisible().catch(() => false)) {
    await measureInteraction(
      ctx,
      'game:chess->study',
      'space-game-open',
      () => studyBtn.click(),
      () => waitSettled(page, 3)
    );
    await measureInteraction(
      ctx,
      'game:back-chess-study->preview',
      'space-game-back',
      () => clickTestId(page, 'nav-back'),
      () => waitVisible(byTestId(page, 'game-choices'))
    );
  }
  await measureInteraction(
    ctx,
    'space:back-chess-deep->games',
    'space-game-back',
    () => clickTestId(page, 'nav-back'),
    () => waitVisible(byTestId(page, 'game-menu-chess'))
  );
}

async function runSokobanAndQuickActionScenarios(
  ctx: MeasureContext
): Promise<void> {
  const { page } = ctx;
  const quickAction = page
    .getByText('Play Sokoban puzzles', { exact: true })
    .first();
  if (await quickAction.isVisible().catch(() => false)) {
    await measureInteraction(
      ctx,
      'space:quick-action-sokoban',
      'space-game-open',
      () => quickAction.click(),
      () => waitVisible(page.getByText('Warehouse basics', { exact: true }).first())
    );
    await measureInteraction(
      ctx,
      'game:sokoban-open-pack',
      'space-game-open',
      () => page.getByText('Warehouse basics', { exact: true }).first().click(),
      () => waitVisible(page.getByText('Play First push', { exact: true }).first())
    );
    await measureInteraction(
      ctx,
      'game:sokoban-open-puzzle',
      'space-game-open',
      () => page.getByText('Play First push', { exact: true }).first().click(),
      () => waitVisible(page.getByText(/Moves 0 · Pushes 0/).first())
    );
    await measureInteraction(
      ctx,
      'game:sokoban-move-key',
      'game-action',
      () => page.keyboard.press('ArrowRight'),
      () => waitVisible(page.getByText(/Moves 1 · Pushes 0/).first())
    );
    await measureInteraction(
      ctx,
      'game:back-sokoban-puzzle->pack',
      'space-game-back',
      () => clickTestId(page, 'nav-back'),
      () => waitVisible(page.getByText('First push').first())
    );
    await measureInteraction(
      ctx,
      'game:back-sokoban-pack->puzzles',
      'space-game-back',
      () => clickTestId(page, 'nav-back'),
      () => waitVisible(page.getByText('Warehouse basics', { exact: true }).first())
    );
    await measureInteraction(
      ctx,
      'game:back-sokoban-puzzles->preview',
      'space-game-back',
      () => clickTestId(page, 'nav-back'),
      () => waitVisible(byTestId(page, 'game-choices'))
    );
    await measureInteraction(
      ctx,
      'space:back-sokoban-deep->games',
      'space-game-back',
      () => clickTestId(page, 'nav-back'),
      () => waitVisible(byTestId(page, 'game-menu-chess'))
    );
  }
}

async function runSpaceScenarios(ctx: MeasureContext): Promise<void> {
  const { page } = ctx;
  await measureInteraction(
    ctx,
    'space:new-space',
    'space-enter',
    () => clickTestId(page, 'space-start'),
    () => waitVisible(byTestId(page, 'game-menu-chess'))
  );

  await runSpaceSheetsScenarios(ctx);

  // Pick multiple games and press Back to Space Home (game picker)
  await pickGameAndBack(ctx, 'chess');
  await pickGameAndBack(ctx, 'connect-four');
  await pickGameAndBack(ctx, 'sokoban');
  await pickGameAndBack(ctx, 'word-tiles');
  await pickGameAndBack(ctx, 'chess', '(warm)');

  // Deep game preview <-> subscreens <-> back to preview <-> back to space home
  await runConnectFourDeepScenarios(ctx);
  await runChessDeepScenarios(ctx);
  await runSokobanAndQuickActionScenarios(ctx);

  // Rapid back-and-forth stress inside Space screen
  await measureInteraction(
    ctx,
    'stress:space-game-back-forth-4x',
    'stress',
    async () => {
      for (let i = 0; i < 4; i++) {
        await clickTestId(page, i % 2 === 0 ? 'game-menu-chess' : 'game-menu-connect-four');
        await waitVisible(byTestId(page, 'game-choices'));
        await clickTestId(page, 'nav-back');
        await waitVisible(byTestId(page, 'game-menu-chess'));
      }
    },
    () => waitVisible(byTestId(page, 'game-menu-chess'))
  );

  // Resize stress while inside Space screen
  const initialSize = page.viewportSize() ?? { width: 390, height: 844 };
  await measureInteraction(
    ctx,
    'resize:space-home-viewports',
    'resize',
    async () => {
      const sizes = [
        { width: 844, height: 390 },
        { width: 1440, height: 900 },
        initialSize,
      ];
      for (const size of sizes) {
        await page.setViewportSize(size);
        await waitSettled(page, 2);
      }
    },
    () => waitVisible(byTestId(page, 'game-menu-chess'))
  );

  // Minimize Space to Spaces Lobby, then re-enter Space from miniplayer!
  await measureInteraction(
    ctx,
    'space:minimize-to-lobby',
    'nav-back',
    async () => {
      const closeBtn = byTestId(page, 'space-close');
      if (await closeBtn.isVisible().catch(() => false)) {
        await closeBtn.click();
      } else {
        await clickTestId(page, 'space-back-to-spaces');
      }
    },
    () => waitVisible(byTestId(page, 'space-start'))
  );

  const miniplayer = page
    .locator('[data-testid^="space-miniplayer-open-"] >> visible=true')
    .first();
  if (await miniplayer.isVisible().catch(() => false)) {
    await measureInteraction(
      ctx,
      'space:reopen-from-miniplayer',
      'space-enter',
      () => miniplayer.click(),
      () => waitVisible(byTestId(page, 'game-menu-chess'))
    );
  }
}

export async function runFullPerformanceJourney(
  ctx: MeasureContext,
  url: string
): Promise<void> {
  await measureColdLaunch(ctx, url, () =>
    waitVisible(byTestId(ctx.page, 'space-start'))
  );
  // Let post-opening prefetch settle before measuring interactive transitions
  await ctx.page.waitForTimeout(400);
  await runTabScenarios(ctx);
  await runProfileAndSettingsScenarios(ctx);
  await runSpaceScenarios(ctx);
}
