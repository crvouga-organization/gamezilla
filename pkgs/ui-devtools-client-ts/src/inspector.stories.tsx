import { createSignal, Match, Switch } from 'solid-js';
import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import {
  EventHistory,
  Inspection,
  InspectSession,
  Investigations,
} from './inspector';

const meta = {
  id: 'tools-session-investigations',
  title: 'Organisms/Inspector/Investigations',
  component: Investigations,
  tags: ['autodocs'],
} satisfies Meta<typeof Investigations>;
export default meta;

/** Follow one session from its roster to the event that last changed it. */
export const Joined: StoryObj = {
  render: () => {
    const [current, visit] =
      createSignal<Parameters<typeof Investigations>[0]['current']>('db');
    return (
      <>
        <Investigations
          name="Session tools"
          available={['db', 'events', 'ui']}
          describe={(id) =>
            id === 'db' ? 'Roster' : id === 'events' ? 'Events' : 'Session'
          }
          current={current()}
          visit={visit}
        />
        <Switch>
          <Match when={current() === 'db'}>
            <Inspection
              subject="roster"
              value={{ host: 'Alex', guest: 'Ira' }}
            />
          </Match>
          <Match when={current() === 'events'}>
            <EventHistory
              entries={[
                { at: 1000, level: 'info', msg: 'Ira joined the room' },
              ]}
            />
          </Match>
          <Match when={current() === 'ui'}>
            <InspectSession name="Host" source="actor">
              Waiting for a move
            </InspectSession>
          </Match>
        </Switch>
      </>
    );
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    await userEvent.click(await page.findByRole('tab', { name: 'Events' }));
    await expect(await page.findByText('Ira joined the room')).toBeVisible();
    await userEvent.click(page.getByRole('tab', { name: 'Session' }));
    await expect(await page.findByText('Waiting for a move')).toBeVisible();
  },
};
