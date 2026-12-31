import {
  arrayOf,
  isAny,
  isSafeInteger,
  isString,
  objectOf,
  optional,
} from '@platform/factory-shared/checked-shape';
import type {
  Pause,
  PauseRecord,
} from '@platform/factory-shared/operations-ports';
import { Paused } from '@platform/factory-shared/paused';
import { Declined, type GitHubApi } from './api';
import type { GitHubConfig } from './github-config';
import { issueNumber } from './naming';

const PAUSE_TITLE = 'Software factory paused';
const isIssue = objectOf({
  number: isSafeInteger,
  title: isString,
  html_url: isString,
  pull_request: optional(isAny),
});
const isIssues = arrayOf(isIssue);

function pauseBody(reason: string, at: string, note: string): string {
  return [`Paused at ${at}.`, '', `Reason: ${reason}`, '', note].join('\n');
}

async function readRecords(
  api: GitHubApi,
  repository: string,
  label: string
): Promise<readonly PauseRecord[]> {
  const found = await api.pages(
    `repos/${repository}/issues?state=open&labels=${label}`
  );
  if (!isIssues(found))
    throw new Paused(`Cannot confirm absence of ${label} issues`);
  return found
    .filter(({ pull_request: pull }) => pull === undefined || pull === null)
    .map(({ number, title, html_url: url }) => ({
      id: String(number),
      title,
      url,
    }));
}

async function ensureLabel(
  api: GitHubApi,
  repository: string,
  label: string
): Promise<void> {
  try {
    await api.rest('POST', `repos/${repository}/labels`, {
      name: label,
      color: 'b60205',
      description:
        'While any open issue has this label, factory workers claim nothing new',
    });
  } catch (error) {
    if (!(error instanceof Declined) || error.status !== 422) throw error;
  }
}

export function pause(
  api: GitHubApi,
  repository: string,
  config: GitHubConfig
): Pause {
  const label = config.labels.paused;
  const at = (path: string) => `repos/${repository}/${path}`;
  const records = () => readRecords(api, repository, label);
  return {
    records,
    active: async () => (await records()).length > 0,
    async place(reason, when) {
      await ensureLabel(api, repository, label);
      const created = await api.rest('POST', at('issues'), {
        title: PAUSE_TITLE,
        body: pauseBody(reason, when, config.pauseNote),
        labels: [label],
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
