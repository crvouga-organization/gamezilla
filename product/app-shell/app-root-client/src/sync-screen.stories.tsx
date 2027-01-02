import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { Page } from '@platform/ui-semantic-client/semantic-page';
import { Empty } from '@platform/ui-semantic-client/semantic-state';
import { CLIENT_CONFIG_SUB } from '@product/app-config-shared/sub';
import { defineSubClient } from '@product/app-module-client/client';
import { composeSubs } from '@product/app-module-shared/compose';
import { EXAMPLE_MEMBERSHIP_SUB } from '@product/auth-client/example-accounts.example';
import { AUTH_SUB } from '@product/auth-shared/sub';
import { PERMISSIONS_SUB } from '@product/permissions-shared/sub';
import { Handles } from '@product/test-ids-shared/handles';
import { expect, userEvent, waitFor, within } from 'storybook/test';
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

function reviewDestination(title: string) {
  return () => {
    const router = useRouter();
    return (
      <Page purpose="settings" route="example-review" trail={[{ name: title }]}>
        <Empty
          scope="document"
          subject="information"
          title={title}
          body="The profile feature draws its own form here."
          action={{ label: 'Back to Sync', onClick: () => router.back() }}
        />
      </Page>
    );
  };
}

const EXAMPLE_PROFILE = defineSubClient({
  name: 'review-profile',
  routes: [
    {
      path: '/profile/details',
      component: reviewDestination('Profile details'),
    },
    {
      path: '/profile/social-privacy',
      component: reviewDestination('Social privacy'),
    },
  ],
});

async function seedRefusedChanges(
  db: SqlClient,
  now: number,
  named: boolean
): Promise<void> {
  const at = new Date(now - REFUSED_AGO_MS).toISOString();
  for (const { id, code, name, seq } of [
    {
      id: '7d0e1b2c-0000-4000-8000-000000000001',
      code: 'VALIDATION_FAILED',
      name: 'updateProfileDetails',
      seq: 1,
    },
    {
      id: '7d0e1b2c-0000-4000-8000-000000000002',
      code: 'FORBIDDEN',
      name: 'updatePrivacySettings',
      seq: 2,
    },
  ]) {
    if (named) {
      await db.run(sql`
        INSERT INTO sync_engine_mutations (
          id, name, args, client_id, seq, created_at, updated_at, deleted_at
        ) VALUES (
          ${id}, ${name}, ${'{}'}, ${EXAMPLE_DEVICE_ID}, ${seq}, ${at}, ${at}, ${at}
        )
      `);
    }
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
}

const meta = {
  id: 'screens-settings-sync-refused',
  title: 'Screens/Settings/Sync refused changes',
  component: SyncScreen,
  parameters: { liveAudio: true },
} satisfies Meta<typeof SyncScreen>;
export default meta;
type Story = StoryObj<typeof meta>;

function syncWithRefusals(named: boolean) {
  return (
    <AppStory
      path="/more/sync"
      app={SYNC_APP}
      subs={[EXAMPLE_PROFILE]}
      synced={[(db, now) => seedRefusedChanges(db, now, named)]}
    />
  );
}

/** A working connection and two rejected edits with separate review paths. */
export const RefusedChanges: Story = {
  render: () => syncWithRefusals(true),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    await waitFor(async () => {
      await expect(page.getAllByTestId(Handles.refusedChange)).toHaveLength(2);
      await expect(page.getByTestId('sync-summary')).toHaveTextContent(
        '2 changes weren’t saved'
      );
      await expect(page.getByTestId('sync-connection')).toHaveTextContent(
        'Connected'
      );
    }, LOADED);
    const profile = page.getByRole('button', { name: /Profile details/ });
    await userEvent.click(profile);
    await expect(
      page.getByRole('link', { name: /Review profile details/ })
    ).toHaveAttribute('href', '/profile/details');
    await userEvent.click(profile);
    await expect(profile).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(page.getByRole('button', { name: /Social privacy/ }));
    await userEvent.click(
      page.getByRole('link', { name: /Review social privacy/ })
    );
    const back = await page.findByRole(
      'button',
      { name: 'Back to Sync' },
      LOADED
    );
    await userEvent.click(back);
    await page.findByRole('button', { name: /Profile details/ }, LOADED);
    await expect(page.getAllByTestId(Handles.refusedChange)).toHaveLength(2);
    await expect(page.getByText('Permission needed')).toBeVisible();
    await expect(canvasElement).not.toHaveTextContent('server message');
  },
};

/** Older records can have no task name. Their private server diagnostics stay hidden. */
export const UnidentifiedChanges: Story = {
  render: () => syncWithRefusals(false),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    const details = await page.findByRole(
      'button',
      { name: /Some details weren’t accepted/ },
      LOADED
    );
    await userEvent.click(details);
    await expect(page.getByText(/Check what you entered/)).toBeVisible();
    await expect(
      page.getByRole('button', { name: /Mark as reviewed/ })
    ).toBeVisible();
    await expect(canvasElement).not.toHaveTextContent('server message');
  },
};
