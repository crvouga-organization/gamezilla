import { createSignal, Show } from 'solid-js';
import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import {
  ExternalJourney,
  type ExternalTab,
  SimulatedUser,
} from './external-session';
import { Application, PreviewShell } from './workspace-entry';

const meta = {
  id: 'tools-session-workspace',
  title: 'Templates/Inspector/Application',
  component: Application,
  tags: ['autodocs'],
} satisfies Meta<typeof Application>;
export default meta;

/** Switch between connected users without discarding the inactive user's session. */
export const ConnectedUsers: StoryObj = {
  render: () => (
    <Application>
      <PreviewShell
        initial="host"
        apps={[
          { id: 'host', label: 'Host', content: () => 'Waiting for a move' },
          { id: 'guest', label: 'Guest', content: () => 'Watching the match' },
        ]}
      />
    </Application>
  ),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    await userEvent.click(
      await page.findByRole('button', { name: 'Next app' })
    );
    await expect(await page.findByText('Watching the match')).toBeVisible();
    await userEvent.click(page.getByRole('button', { name: 'Previous app' }));
    await expect(page.getByText('Waiting for a move')).toBeVisible();
  },
};

/** A local document can be closed to return to the originating session. */
export const LinkedDocument: StoryObj = {
  render: () => {
    const url = 'https://example.test/rules';
    const [tab, setTab] = createSignal<ExternalTab | null>({
      id: 1,
      page: {
        kind: 'document',
        url,
        html: '<main>Each player takes one turn.</main>',
      },
    });
    const leave = () => setTab(null);
    return (
      <Application>
        <SimulatedUser active device={{ width: 360, height: 640 }}>
          <Show when={tab() === null}>Back to the game</Show>
          <ExternalJourney
            environment="simulation"
            browser={{
              tab,
              address: () => tab()?.page.url ?? null,
              navigate: leave,
              post: leave,
              close: leave,
            }}
          />
        </SimulatedUser>
      </Application>
    );
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    await expect(
      await page.findByTestId('harness-browser-address')
    ).toHaveTextContent('example.test');
    await userEvent.click(page.getByRole('button', { name: 'Close' }));
    await expect(await page.findByText('Back to the game')).toBeVisible();
  },
};
