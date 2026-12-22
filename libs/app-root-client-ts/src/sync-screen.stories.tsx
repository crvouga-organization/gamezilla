import { CLIENT_CONFIG_SUB } from '@libs/app-config-shared-ts/sub';
import { EXAMPLE_MEMBERSHIP_SUB } from '@libs/auth-client-ts/example-accounts.example';
import { AUTH_SUB } from '@libs/auth-shared-ts/sub';
import { PERMISSIONS_SUB } from '@libs/permissions-shared-ts/sub';
import { composeSubs } from '@libs/sub-shared-ts/compose';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';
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
      for (const card of cards) await expect(card).toBeVisible();
    }, LOADED);
  },
};
