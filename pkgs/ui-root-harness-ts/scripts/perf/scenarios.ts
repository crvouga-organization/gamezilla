import {
  byTestId,
  clickTestId,
  type MeasureContext,
  measureColdLaunch,
  measureInteraction,
  PERF_TIMEOUT_MS,
  waitSettled,
  waitVisible,
} from './measure-step';
import { runSpaceScenarios } from './scenarios-space';

async function runWarmTabScenarios(ctx: MeasureContext): Promise<void> {
  const { page } = ctx;
  await measureInteraction(ctx, {
    id: 'tab:profile->spaces (return)',
    category: 'tab-warm',
    act: () => clickTestId(page, 'tab-spaces'),
    waitReady: () => waitVisible(byTestId(page, 'space-start')),
  });
  await measureInteraction(ctx, {
    id: 'tab:spaces->search (warm)',
    category: 'tab-warm',
    act: () => clickTestId(page, 'tab-search'),
    waitReady: () => waitVisible(byTestId(page, 'search-input')),
  });
  await measureInteraction(ctx, {
    id: 'tab:search->profile (warm)',
    category: 'tab-warm',
    act: () => clickTestId(page, 'tab-profile'),
    waitReady: () => waitVisible(byTestId(page, 'profile-display-username')),
  });
}

async function runTabScenarios(ctx: MeasureContext): Promise<void> {
  const { page } = ctx;
  await measureInteraction(ctx, {
    id: 'tab:spaces->search (cold)',
    category: 'tab-cold',
    act: () => clickTestId(page, 'tab-search'),
    waitReady: () => waitVisible(byTestId(page, 'search-input')),
  });
  await measureInteraction(ctx, {
    id: 'input:search-type',
    category: 'game-action',
    act: async () => {
      const input = byTestId(page, 'search-input').locator('input').first();
      await input.click();
      await input.fill('alice');
    },
    waitReady: () => waitSettled(page, 2),
  });
  await measureInteraction(ctx, {
    id: 'tab:search->notifications (cold)',
    category: 'tab-cold',
    act: () => clickTestId(page, 'tab-notifications'),
    waitReady: () =>
      page
        .locator(
          '[data-testid="notifications-filter-all"], [data-testid="permission-denial"], [role="heading"]:has-text("Notifications"), h1:has-text("Notifications")'
        )
        .first()
        .waitFor({ state: 'visible', timeout: PERF_TIMEOUT_MS }),
  });
  await measureInteraction(ctx, {
    id: 'tab:notifications->profile (cold)',
    category: 'tab-cold',
    act: () => clickTestId(page, 'tab-profile'),
    waitReady: () => waitVisible(byTestId(page, 'profile-display-username')),
  });
  await runWarmTabScenarios(ctx);
}

async function runProfileEditScenarios(ctx: MeasureContext): Promise<void> {
  const { page } = ctx;
  await measureInteraction(ctx, {
    id: 'nav:profile->edit',
    category: 'nav-forward',
    act: () => clickTestId(page, 'profile-edit'),
    waitReady: () => waitVisible(byTestId(page, 'profile-edit-username')),
  });
  await measureInteraction(ctx, {
    id: 'nav:profile-edit->avatar',
    category: 'nav-forward',
    act: () => clickTestId(page, 'profile-edit-avatar'),
    waitReady: () => waitVisible(byTestId(page, 'profile-avatar-save')),
  });
  await measureInteraction(ctx, {
    id: 'back:avatar->profile-edit',
    category: 'nav-back',
    act: () => clickTestId(page, 'nav-back'),
    waitReady: () => waitVisible(byTestId(page, 'profile-edit-username')),
  });
  await measureInteraction(ctx, {
    id: 'back:profile-edit->profile',
    category: 'nav-back',
    act: () => clickTestId(page, 'nav-back'),
    waitReady: () => waitVisible(byTestId(page, 'profile-display-username')),
  });
}

async function runMoreSettingsScenarios(ctx: MeasureContext): Promise<void> {
  const { page } = ctx;
  await measureInteraction(ctx, {
    id: 'menu:open-account-menu',
    category: 'sheet',
    act: () => clickTestId(page, 'status-current-user'),
    waitReady: () => waitVisible(byTestId(page, 'global-menu-settings')),
  });
  await measureInteraction(ctx, {
    id: 'nav:account-menu->more',
    category: 'nav-forward',
    act: () => clickTestId(page, 'global-menu-settings'),
    waitReady: () => waitVisible(byTestId(page, 'settings-about')),
  });
  await measureInteraction(ctx, {
    id: 'nav:more->account',
    category: 'nav-forward',
    act: () => clickTestId(page, 'settings-account'),
    waitReady: () =>
      page
        .locator(
          '[data-testid="account-sign-in"], [data-testid="account-devices"], [data-testid="account-sign-out"]'
        )
        .locator('visible=true')
        .first()
        .waitFor({ state: 'visible', timeout: PERF_TIMEOUT_MS }),
  });
  await measureInteraction(ctx, {
    id: 'back:account->more',
    category: 'nav-back',
    act: () => clickTestId(page, 'nav-back'),
    waitReady: () => waitVisible(byTestId(page, 'settings-about')),
  });
  await measureInteraction(ctx, {
    id: 'nav:more->about',
    category: 'nav-forward',
    act: () => clickTestId(page, 'settings-about'),
    waitReady: () => waitVisible(byTestId(page, 'about-version')),
  });
  await measureInteraction(ctx, {
    id: 'back:about->more',
    category: 'nav-back',
    act: () => clickTestId(page, 'nav-back'),
    waitReady: () => waitVisible(byTestId(page, 'settings-about')),
  });
}

async function runProfileAndSettingsScenarios(
  ctx: MeasureContext
): Promise<void> {
  const { page } = ctx;
  await runProfileEditScenarios(ctx);
  await runMoreSettingsScenarios(ctx);
  await measureInteraction(ctx, {
    id: 'back:more->profile',
    category: 'nav-back',
    act: () => clickTestId(page, 'nav-back'),
    waitReady: () => waitVisible(byTestId(page, 'profile-display-username')),
  });
  await measureInteraction(ctx, {
    id: 'tab:profile->spaces (post-settings)',
    category: 'tab-warm',
    act: () => clickTestId(page, 'tab-spaces'),
    waitReady: () => waitVisible(byTestId(page, 'space-start')),
  });
}

export async function runFullPerformanceJourney(
  ctx: MeasureContext,
  url: string
): Promise<void> {
  await measureColdLaunch(ctx, url, () =>
    waitVisible(byTestId(ctx.page, 'space-start'))
  );
  await ctx.page.waitForTimeout(400);
  await runTabScenarios(ctx);
  await runProfileAndSettingsScenarios(ctx);
  await runSpaceScenarios(ctx);
}
