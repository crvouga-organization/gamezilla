import type { KnownDefect } from '@platform/exploratory-testing-shared/exploratory-suite';
import { rightsTarget } from '../src/targets';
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
    'letting everybody direct the synthetic people',
    'commands.only-the-entitled-have-an-effect',
    { commandAllSyntheticUsers: 'public' }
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
];
