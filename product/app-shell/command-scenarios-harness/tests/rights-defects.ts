import type { KnownDefect } from '@platform/exploratory-testing-shared/exploratory-suite';
import sql from '@platform/sql-shared/sql';
import { withTampering } from '@product/product-server-harness/tampered-connection';
import { rightsTarget } from '../src/command-target';
import type { Rights } from './broken-rights';
import { withBrokenRights } from './broken-rights';

const CORRECT = rightsTarget();

function defect(name: string, breaks: string, wrong: Rights): KnownDefect {
  return {
    name,
    breaks,
    faulty: withBrokenRights(CORRECT, wrong),
    correct: CORRECT,
  };
}

export const RIGHTS_DEFECTS: readonly KnownDefect[] = [
  defect(
    'letting everybody watch a live session',
    'commands.only-the-entitled-have-an-effect',
    { 'observatory.watchLiveSession': 'public' }
  ),
  defect(
    'asking for the right to have friends before a notification is archived',
    'commands.the-refused-hear-why',
    { archiveNotification: 'friends:use' }
  ),
  defect(
    'letting only the team rename a space',
    'commands.the-entitled-are-not-turned-away',
    { renameSpace: 'admin:access' }
  ),
  defect(
    'exporting personal data without asking for a new sign-in',
    'commands.private-requests-need-a-recent-proof',
    { requestPersonalDataExport: 'billing:manage' }
  ),
  {
    name: 'saving refusal notices for the wrong device',
    breaks: 'commands.refusals-reach-the-sender',
    faulty: rightsTarget({
      parts: withTampering({
        on: 'INSERT INTO sync_engine_write_rejections',
        then: ([id]) => sql`UPDATE sync_engine_write_rejections
          SET client_id = ${'another-device'} WHERE id = ${String(id)}`,
      }),
    }),
    correct: CORRECT,
  },
];
