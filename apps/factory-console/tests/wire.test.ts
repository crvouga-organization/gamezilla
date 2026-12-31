import { test } from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import { toOverview } from '../src/wire';

function expectEqual(actual: unknown, expected: unknown, label: string): void {
  if (!isDeepStrictEqual(actual, expected))
    throw new Error(
      `${label}: ${JSON.stringify(actual)} !== ${JSON.stringify(expected)}`
    );
}

const PAYLOAD = {
  name: 'owner/repo',
  providers: { tracker: 'local', host: 'github' },
  links: { home: 'https://example.test/owner/repo' },
  fetchedAt: 'now',
  stale: false,
  errors: {},
  status: {
    paused: true,
    pauses: [{ id: '7', title: 'Paused', url: 'u' }],
    autoMerge: [{ id: '9', title: 'Armed', url: 'u' }],
  },
  settings: [{ name: 'FACTORY_ENABLED', value: 'true' }],
  queue: [{ id: '5', title: 'Ready', url: 'u', createdAt: 't', labels: [] }],
  requests: [
    {
      id: '9',
      title: 'Change',
      url: 'u',
      branch: 'work/9',
      createdAt: 't',
      autoMerge: true,
      author: 'factory',
    },
  ],
  factoryRuns: [
    {
      id: 3,
      title: 'Sweep',
      trigger: 'schedule',
      phase: 'running',
      outcome: 'none',
      createdAt: 't',
      updatedAt: 't',
      url: 'u',
    },
  ],
};

test('the provider-neutral overview becomes the view model the screens read', () => {
  const overview = toOverview(PAYLOAD);
  expectEqual(overview.repo, 'owner/repo', 'name');
  expectEqual(
    overview.links?.['home'],
    'https://example.test/owner/repo',
    'link'
  );
  expectEqual(
    overview.status,
    {
      paused: true,
      pauseIssues: [{ id: '7', number: 7, title: 'Paused', url: 'u' }],
      armed: [{ id: '9', number: 9, title: 'Armed', url: 'u' }],
    },
    'status'
  );
  expectEqual(
    overview.pulls,
    [
      {
        id: '9',
        number: 9,
        title: 'Change',
        url: 'u',
        headRefName: 'work/9',
        createdAt: 't',
        author: 'factory',
        autoMergeRequest: {},
      },
    ],
    'requests'
  );
  expectEqual(
    overview.factoryRuns?.[0],
    {
      databaseId: 3,
      displayTitle: 'Sweep',
      status: 'in_progress',
      conclusion: null,
      createdAt: 't',
      updatedAt: 't',
      url: 'u',
      event: 'schedule',
    },
    'sweep'
  );
  expectEqual(overview.triage, undefined, 'a section that failed stays absent');
  expectEqual(overview.runs, undefined, 'runs');
});

test('an answer in another shape is refused', () => {
  let refused = false;
  try {
    toOverview({ repo: 'owner/repo' });
  } catch {
    refused = true;
  }
  expectEqual(refused, true, 'refused');
});
