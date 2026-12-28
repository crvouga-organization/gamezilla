import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { UsageScreenView } from './usage-screen-view';

const meta = {
  id: 'screens-account-usage',
  title: 'Screens/Account/Usage',
  component: UsageScreenView,
  tags: ['autodocs'],
  parameters: {
    appRouter: true,
    controls: {
      exclude: [
        'matchedGames',
        'onlineGames',
        'puzzlesPlayed',
        'ratedPuzzles',
        'puzzleHints',
        'hostedSpaces',
        'recharge',
      ],
    },
  },
  args: {
    isLoading: false,
    online: true,
    matchedGames: { remaining: 9, limit: 15 },
    onlineGames: { remaining: 14, limit: 20 },
    puzzlesPlayed: { remaining: 38, limit: 50 },
    ratedPuzzles: { remaining: 4, limit: 5 },
    puzzleHints: { remaining: 11, limit: 15 },
    hostedSpaces: { active: 0, limit: 1 },
    recharge: {
      available: true,
      busy: false,
      failed: false,
      onWatchAd: fn(),
    },
    canSubscribe: true,
    canSignIn: false,
    onOpenBilling: fn(),
    onSignIn: fn(),
  },
} satisfies Meta<typeof UsageScreenView>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Free signed-in account with remaining daily quotas, ad recharge, and Plus upgrade. */
export const FreeAccount: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('usage-matched-games')).toHaveTextContent(
      '9 / 15'
    );
    await userEvent.click(canvas.getByTestId('usage-see-plans'));
    await expect(args.onOpenBilling).toHaveBeenCalledTimes(1);
  },
};

/** Plus member with unlimited quotas and no upgrade or ad-recharge section. */
export const PlusUnlimited: Story = {
  args: {
    matchedGames: { remaining: null, limit: null },
    onlineGames: { remaining: null, limit: null },
    puzzlesPlayed: { remaining: null, limit: null },
    ratedPuzzles: { remaining: null, limit: null },
    puzzleHints: { remaining: null, limit: null },
    hostedSpaces: { active: 2, limit: null },
    recharge: null,
    canSubscribe: false,
  },
};

/** Exhausted matched-game quota with ad recharge ready to launch. */
export const ExhaustedWithRecharge: Story = {
  args: {
    matchedGames: { remaining: 0, limit: 15 },
    onlineGames: { remaining: 0, limit: 20 },
    puzzlesPlayed: { remaining: 0, limit: 50 },
    ratedPuzzles: { remaining: 0, limit: 5 },
    puzzleHints: { remaining: 0, limit: 15 },
    hostedSpaces: { active: 1, limit: 1 },
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const watch = canvas.getByTestId('usage-watch-ad');
    const panel = watch.closest('[role="group"]')?.getBoundingClientRect();
    if (!panel) throw new Error('Missing recharge panel');
    const ad = watch.getBoundingClientRect();
    const plans = canvas.getByTestId('usage-see-plans').getBoundingClientRect();
    const inset = ad.left - panel.left;
    await expect(inset).toBeGreaterThan(0);
    await expect(panel.right - ad.right).toBeCloseTo(inset);
    await expect(ad.top - panel.top).toBeCloseTo(inset);
    await expect(panel.bottom - plans.bottom).toBeCloseTo(inset);
    await expect(plans.left).toBeCloseTo(ad.left);
    await expect(plans.right).toBeCloseTo(ad.right);
    await expect(plans.top - ad.bottom).toBeGreaterThan(0);
    await expect(plans.top - ad.bottom).toBeLessThanOrEqual(inset);
    await userEvent.click(watch);
    await expect(args.recharge?.onWatchAd).toHaveBeenCalledTimes(1);
  },
};

/** Ad reward failed: error alert is shown alongside retry and upgrade actions. */
export const RechargeFailed: Story = {
  args: {
    matchedGames: { remaining: 0, limit: 15 },
    recharge: {
      available: true,
      busy: false,
      failed: true,
      onWatchAd: fn(),
    },
  },
};

/** Offline state disables ad recharge and explains why reconnection is needed. */
export const Offline: Story = {
  args: {
    online: false,
    matchedGames: { remaining: 0, limit: 15 },
  },
};

/** Guest player sees daily limits and a sign-in action instead of billing. */
export const GuestSignIn: Story = {
  args: {
    matchedGames: { remaining: 3, limit: 10 },
    onlineGames: { remaining: 7, limit: 10 },
    puzzlesPlayed: { remaining: 18, limit: 25 },
    ratedPuzzles: { remaining: 2, limit: 5 },
    puzzleHints: { remaining: 3, limit: 5 },
    hostedSpaces: { active: 0, limit: 0 },
    recharge: null,
    canSubscribe: false,
    canSignIn: true,
  },
};

/** Initial loading state before quota data is ready. */
export const Loading: Story = {
  args: {
    isLoading: true,
  },
};
