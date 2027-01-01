import { AppStory } from '@product/app-root-client/app-story.example';
import { APP } from '@product/app-shell-shared/app-subs-boot';
import { OpeningHandles as Handles } from '@product/test-ids-shared/opening-handles';
import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { APP_SUB_CLIENTS } from './app-sub-clients';
import { FreshLandingHome } from './fresh-landing-home';

const meta = {
  id: 'screens-app-fresh-landing',
  title: 'Screens/App/Fresh landing',
  component: FreshLandingHome,
  parameters: { appViewport: true },
} satisfies Meta<typeof FreshLandingHome>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The home page as it is served, before any code has run. */
export const Served: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const shown = await canvas.findByText('No spaces yet');
    await expect(shown).toBeVisible();
    await expect(
      canvas.getByText(
        'Choose New space to pick a game. Play solo or invite friends with a link.'
      )
    ).toBeVisible();
    await expect(
      canvas.getByRole('button', { name: 'New space' })
    ).toBeVisible();
    await expect(canvas.getByRole('tab', { name: 'Games' })).toBeVisible();
    await expect(
      canvas.getAllByRole('button', { name: /^Play / }).map((b) => b.innerText)
    ).toEqual(['Play now']);
  },
};

/** The live home page lets a guest browse every game before starting a space. */
export const Games: Story = {
  render: () => (
    <AppStory path="/" app={APP} subs={APP_SUB_CLIENTS} visitor="guest" />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const lobby = within(
      await canvas.findByTestId(Handles.spacesListReady, undefined, {
        timeout: 15_000,
      })
    );
    const tab = lobby.getByRole('tab', { name: 'Games' });
    await userEvent.click(tab);
    const games = within(await lobby.findByTestId('browse-games'));
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    await expect(games.getAllByTestId(/^browse-game-/)).toHaveLength(10);
    await userEvent.click(games.getByText('Puzzles'));
    await expect(games.getAllByTestId(/^browse-game-/)).toHaveLength(4);
    await expect(games.getByTestId('browse-game-numberlink')).toHaveTextContent(
      'Join matching numbers'
    );
    await expect(
      canvas.getByRole('button', { name: 'New space' })
    ).toBeVisible();
    await userEvent.click(games.getByText('All games'));
    await expect(games.getAllByTestId(/^browse-game-/)).toHaveLength(10);
  },
};
