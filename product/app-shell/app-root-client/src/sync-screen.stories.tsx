import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { CLIENT_CONFIG_SUB } from '@product/app-config-shared/sub';
import { composeSubs } from '@product/app-module-shared/compose';
import { EXAMPLE_MEMBERSHIP_SUB } from '@product/auth-client/example-accounts.example';
import { AUTH_SUB } from '@product/auth-shared/sub';
import { PERMISSIONS_SUB } from '@product/permissions-shared/sub';
import { Handles } from '@product/test-ids-shared/handles';
import { expect, waitFor, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { EXAMPLE_DEVICE_ID } from './app-session.example';
import { AppStory } from './app-story.example';
import { SyncScreen } from './sync-screen';

const LOADED = { timeout: 15_000 };
const REFUSED_AGO_MS = 5 * 60 * 1000;

const SYNC_APP = composeSubs([
  AUTH_SUB,
  CLIENT_CONFIG_SUB,
  PERMISSIONS_SUB,
  EXAMPLE_MEMBERSHIP_SUB,
]);

async function seedRefusedChanges(db: SqlClient, now: number): Promise<void> {
  const at = new Date(now - REFUSED_AGO_MS).toISOString();
  for (const { id, code } of [
    { id: '7d0e1b2c-0000-4000-8000-000000000001', code: 'VALIDATION_FAILED' },
    { id: '7d0e1b2c-0000-4000-8000-000000000002', code: 'FORBIDDEN' },
  ])
    await db.run(sql`
      INSERT INTO sync_engine_write_rejections (
        id, mutation_id, client_id, code, message, acknowledged,
        created_at, updated_at
      ) VALUES (
        ${id}, ${id}, ${EXAMPLE_DEVICE_ID}, ${code}, ${'server message'},
        ${0}, ${at}, ${at}
      )
    `);
}

const meta = {
  id: 'screens-settings-sync-refused',
  title: 'Screens/Settings/Sync refused changes',
  component: SyncScreen,
  parameters: { liveAudio: true },
} satisfies Meta<typeof SyncScreen>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Changes the server refused are told over the Sync screen, each dismissible. */
export const RefusedChanges: Story = {
  render: () => (
    <AppStory
      path="/more/sync"
      app={SYNC_APP}
      subs={[]}
      synced={[seedRefusedChanges]}
    />
  ),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    await waitFor(async () => {
      const cards = page.getAllByTestId(Handles.refusedChange);
      await expect(cards).toHaveLength(2);
      await expect(page.getByTestId('sync-summary')).toHaveTextContent(
        '2 changes weren’t saved'
      );
      await expect(
        page.getByText('Some details weren’t accepted')
      ).toBeVisible();
      await expect(page.getByText('Permission needed')).toBeVisible();
      await expect(
        page.getByRole('button', {
          name: 'Dismiss “Some details weren’t accepted”',
        })
      ).toBeVisible();
      await expect(
        page.getByRole('button', { name: 'Dismiss “Permission needed”' })
      ).toBeVisible();
      for (const card of cards) {
        await expect(card).toBeVisible();
        await expect(card).not.toHaveTextContent('server message');
      }
    }, LOADED);
  },
};
