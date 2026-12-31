import {
  arrayOf,
  isAny,
  isSafeInteger,
  isString,
  objectOf,
  optional,
} from '../../../checked-shape';
import { Paused } from '../../domain/paused';
import type { Pause, PauseRecord } from '../../ports/operations';
import { Declined, type GitHubApi } from './api';
import { PAUSE_LABEL } from './labels';
import { issueNumber } from './naming';

const PAUSE_TITLE = 'Software factory paused';
const isIssue = objectOf({
  number: isSafeInteger,
  title: isString,
  html_url: isString,
  pull_request: optional(isAny),
});
const isIssues = arrayOf(isIssue);

function pauseBody(reason: string, at: string): string {
  return [
    `Paused at ${at}.`,
    '',
    `Reason: ${reason}`,
    '',
    'While this issue is open the factory dispatches no workers, its merge queue',
    'does nothing, and automated releases and infra applies are halted.',
    'Rollback and release recovery stay available.',
    '',
    'Resume with `bun run factory resume`, or close this issue.',
  ].join('\n');
}

async function readRecords(
  api: GitHubApi,
  repository: string
): Promise<readonly PauseRecord[]> {
  const found = await api.pages(
    `repos/${repository}/issues?state=open&labels=${PAUSE_LABEL}`
  );
  if (!isIssues(found))
    throw new Paused('Cannot confirm absence of factory-paused issues');
  return found
    .filter(({ pull_request: pull }) => pull === undefined || pull === null)
    .map(({ number, title, html_url: url }) => ({
      id: String(number),
      title,
      url,
    }));
}

async function ensureLabel(api: GitHubApi, repository: string): Promise<void> {
  try {
    await api.rest('POST', `repos/${repository}/labels`, {
      name: PAUSE_LABEL,
      color: 'b60205',
      description:
        'While any open issue has this label, factory workers claim nothing new',
    });
  } catch (error) {
    if (!(error instanceof Declined) || error.status !== 422) throw error;
  }
}

export function pause(api: GitHubApi, repository: string): Pause {
  const at = (path: string) => `repos/${repository}/${path}`;
  const records = () => readRecords(api, repository);
  return {
    records,
    active: async () => (await records()).length > 0,
    async place(reason, when) {
      await ensureLabel(api, repository);
      const created = await api.rest('POST', at('issues'), {
        title: PAUSE_TITLE,
        body: pauseBody(reason, when),
        labels: [PAUSE_LABEL],
      });
      if (!isIssue(created))
        throw new Error('GitHub created the pause issue in an unknown shape');
      return {
        id: String(created.number),
        title: PAUSE_TITLE,
        url: created.html_url,
      };
    },
    async note(id, text) {
      await api.rest('POST', at(`issues/${issueNumber(id)}/comments`), {
        body: text,
      });
    },
    async lift(id, when) {
      const issue = at(`issues/${issueNumber(id)}`);
      await api.rest('POST', `${issue}/comments`, {
        body: `Resumed at ${when}.`,
      });
      await api.rest('PATCH', issue, {
        state: 'closed',
        state_reason: 'completed',
      });
    },
  };
}
