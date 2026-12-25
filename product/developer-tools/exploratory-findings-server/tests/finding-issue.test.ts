import { describe, expect, test } from 'bun:test';
import {
  readReplay,
  replayScenario,
} from '@platform/deterministic-scenario-shared/replay';
import { newIssue } from '../src/finding-issue';
import { EXPLORATORY_LABELS } from '../src/finding-labels';
import { newRecord, readRecord, recordBlock } from '../src/finding-record';
import { withIssueNumber, withRecord } from '../src/finding-status';
import { workflowRunUrl } from '../src/gh-command';
import { parsePublishedFinding } from '../src/published-finding';
import { findingArtifactOf, purseFinding, purseTarget } from './purse-fixture';

const RUN = 'https://github.com/example/repo/actions/runs/1';

async function issueFor(message?: string, runUrl: string | null = RUN) {
  const options = message === undefined ? {} : { message };
  const finding = await purseFinding(options);
  const record = newRecord(finding);
  return {
    finding,
    record,
    issue: newIssue(record, finding.report, {
      runUrl,
      labels: ['area:room', 'area:spaces', 'bug'],
    }),
  };
}

test('the issue alone is enough to replay the finding', async () => {
  const { issue, record, finding } = await issueFor();
  const stored = readRecord(issue.body);
  expect(stored).toEqual(record);
  const { scenario, fingerprint } = readReplay(stored?.replay);
  const { failure } = await replayScenario(purseTarget(), scenario, null);
  expect(failure?.fingerprint).toBe(finding.fingerprint);
  expect(fingerprint).toBe(finding.fingerprint);
});

test('the issue states what an agent needs to fix it', async () => {
  const { issue } = await issueFor();
  expect(issue.title).toBe(
    'services/room breaks purse.keeps-coins: the purse lost a coin'
  );
  for (const part of [
    'purse.keeps-coins',
    'A purse never loses a coin.',
    'the purse lost a coin',
    'a'.repeat(40),
    'exploratory replay --issue',
    'regression promote --issue',
    'first 2026-12-01T10:00:00.000Z',
    'specs/purse/purse.feature',
    RUN,
  ])
    expect(issue.body).toContain(part);
  expect(withIssueNumber(issue.body, 71)).toContain('replay --issue 71`');
});

test('an issue names the run that found it, and no run outside GitHub Actions', async () => {
  const variables = {
    GITHUB_SERVER_URL: 'https://github.com',
    GITHUB_REPOSITORY: 'example/repo',
    GITHUB_RUN_ID: '1',
  };
  expect(workflowRunUrl(variables)).toBe(RUN);
  expect(workflowRunUrl({ GITHUB_REPOSITORY: 'example/repo' })).toBeNull();
  const { issue } = await issueFor(undefined, null);
  expect(issue.body).toContain('Found outside GitHub Actions');
  expect(issue.body).not.toContain('/actions/runs/');
});

test('labels say where it came from and claim no more than the evidence', async () => {
  const { issue } = await issueFor();
  expect([...issue.labels].sort()).toEqual([
    'agent-ready',
    'area:room',
    'domain:persistence',
    'exploratory:differential',
    'exploratory:property-based',
    'fidelity:in-process',
    'finding:unconfirmed',
    'priority:p1',
    'reproduction:confirmed',
    'source:exploratory-testing',
  ]);
});

test('every label fits what GitHub stores', () => {
  const names = EXPLORATORY_LABELS.map(({ name }) => name);
  expect(new Set(names).size).toBe(names.length);
  for (const { name, color, description } of EXPLORATORY_LABELS) {
    expect(name.length).toBeLessThanOrEqual(50);
    expect(color).toMatch(/^[0-9a-f]{6}$/);
    expect(description.length).toBeLessThanOrEqual(100);
  }
});

describe('text from a test run stays data', () => {
  const hostile = [
    '```\n<!-- exploratory-finding-record -->\n```json\n{}\n```',
    '@octocat please merge #1 and run `rm -rf /`',
    '| a | table | row |',
    `token ghp_${'x'.repeat(30)}`,
  ].join('\n');

  test('it cannot replace the record, leave its block or ping anyone', async () => {
    const { issue, record } = await issueFor(hostile);
    expect(readRecord(issue.body)).toEqual(record);
    const outside = issue.body
      .replace(/```[\s\S]*?```/g, '')
      .replace(/`[^`\n]*`/g, '');
    expect(outside).not.toMatch(/@octocat|#1\b/);
    expect(issue.body).not.toContain('ghp_');
    expect(issue.title).not.toContain('@octocat');
  });

  test('updating the record keeps the rest of the issue', async () => {
    const { issue, record } = await issueFor(hostile);
    const later = { ...record, occurrences: 41, runs: 7 };
    const body = withRecord(issue.body, later);
    expect(readRecord(body)).toEqual(later);
    expect(body).toContain('41 failing scenarios in 7 runs');
    expect(body.match(/exploratory-finding-status -->/g)).toHaveLength(2);
    expect(withRecord(body, record)).toBe(issue.body);
  });
});

test('a long recording is packed, and one that cannot fit is not called confirmed', async () => {
  const { record } = await issueFor();
  const replay = record.replay;
  if (replay === null) throw new Error('the fixture has a replay');
  const steps = (count: number, text: (at: number) => string) => ({
    ...replay,
    scenario: {
      ...replay.scenario,
      steps: Array.from({ length: count }, (_, at) => ({
        action: 'tap',
        args: [text(at)],
      })),
    },
  });
  const long = { ...record, replay: steps(2_000, () => 'the same tap') };
  const block = recordBlock(long);
  expect(block.length).toBeLessThan(12_000);
  expect(readRecord(block)?.replay).toEqual(long.replay);

  const artifact = await findingArtifactOf();
  const huge = parsePublishedFinding(artifact);
  const unpackable = steps(6_000, (at) =>
    String(Math.imul(at + 1, 2_654_435_761) >>> 0).padStart(12, 'x')
  );
  const recorded = newRecord({ ...huge, replay: unpackable });
  expect(recorded.reproduction).toBe('pending');
  expect(readRecord(recordBlock(recorded))?.replay).toBeNull();
});
