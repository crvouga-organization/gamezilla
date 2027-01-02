import sql from '@platform/sql-shared/sql';
import { ClientConfigKey } from '@product/app-config-shared/client-config-keys';
import { buildPermissionPolicy } from '@product/permissions-shared/permission-policy';
import { Handles } from '@product/test-ids-shared/handles';
import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { seedPeople } from './example-people.example';
import { MY_SPACE, seedSpace } from './example-spaces.example';
import { spacesApp } from './space-app-story.example';
import { SpacesScreen } from './spaces-screen';

const LOADED = { timeout: 15_000 };

const meta = {
  id: 'screens-app-spaces',
  title: 'Screens/App/Spaces',
  component: SpacesScreen,
  parameters: { liveAudio: true, appViewport: true },
  render: () => spacesApp()(),
} satisfies Meta<typeof SpacesScreen>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A first visit has no spaces yet and can start one. */
export const FirstVisit: Story = {
  render: () => spacesApp({ visitor: 'guest', synced: [] })(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const shown = await canvas.findByText('No spaces yet', undefined, LOADED);
    await expect(shown).toBeVisible();
    await expect(canvas.getByTestId(Handles.spaceStart)).toBeVisible();
  },
};

/** A configured hosting limit directs the host to Usage. */
export const HostingLimitReached: Story = {
  render: () =>
    spacesApp({
      synced: [
        seedPeople,
        seedSpace(MY_SPACE),
        async (db, now) => {
          const policy = buildPermissionPolicy({
            usageLimits: { hostedSpaces: { guest: 1, account: 1 } },
          });
          const stamp = new Date(now).toISOString();
          await db.run(sql`
          INSERT INTO client_config (id, value, created_at, updated_at)
          VALUES (${ClientConfigKey.permissionPolicy}, ${JSON.stringify(policy)}, ${stamp}, ${stamp})
          ON CONFLICT (id) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
        `);
        },
      ],
    })(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByRole(
      'button',
      { name: /^Open space Chess with friends/ },
      LOADED
    );
    await userEvent.click(canvas.getByTestId(Handles.spaceStart));
    const page = within(document.body);
    const shown = await page.findByTestId(
      Handles.spacesHostingLimit,
      undefined,
      LOADED
    );
    await expect(shown).toBeVisible();
    await expect(
      page.getByTestId(`${Handles.spacesHostingLimit}-action`)
    ).toHaveTextContent('View usage');
  },
};
