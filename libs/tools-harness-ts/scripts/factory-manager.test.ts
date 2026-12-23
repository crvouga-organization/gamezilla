import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const FILE = join(import.meta.dirname, 'factory-manager.json');

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === 'string';
}

function hasManagerKeys(value: Record<string, unknown>): boolean {
  const keys = Object.keys(value);
  return (
    keys.length === 2 &&
    keys.includes('intervalMs') &&
    keys.includes('managerPrompt')
  );
}

function stringLines(value: unknown): readonly string[] | null {
  if (!Array.isArray(value) || !value.every(isString)) return null;
  return value;
}

function managerConfig(value: unknown): {
  readonly intervalMs: number;
  readonly managerPrompt: string;
} | null {
  if (!isRecord(value) || !hasManagerKeys(value)) return null;
  const intervalMs = value['intervalMs'];
  const lines = stringLines(value['managerPrompt']);
  if (typeof intervalMs !== 'number' || lines === null) return null;
  return { intervalMs, managerPrompt: lines.join('\n') };
}

test('checked-in factory manager config prefers Grok, then the personal Claude account', () => {
  const config = managerConfig(JSON.parse(readFileSync(FILE, 'utf8')));
  expect(config).not.toBeNull();
  if (config === null) return;
  expect(config.intervalMs).toBe(300_000);
  const { managerPrompt } = config;
  const grok = managerPrompt.indexOf(
    '1. instanceId `grok_2`, model `grok-4.7-build-fast`'
  );
  const personal = managerPrompt.indexOf(
    '2. instanceId `claude_bjvouga`, model `claude-sonnet-5-5`'
  );
  expect(grok).toBeGreaterThanOrEqual(0);
  expect(personal).toBeGreaterThan(grok);
  expect(managerPrompt).toContain(
    'Do not pass `claudeAgent`, `codex`, or any model that is not one of the three candidates.'
  );
  expect(managerPrompt).toContain(
    'If every candidate is disabled or blocked, launch no workers this sweep.'
  );
  expect(managerPrompt).not.toContain('instanceId `claudeAgent`');
  expect(managerPrompt).not.toContain('instanceId `codex`');
  expect(managerPrompt).not.toContain('instanceId `antigravity`');
  expect(managerPrompt).toContain('Total fleet cap: 10 busy `Factory ·`');
  expect(managerPrompt).toContain('t3_environment_links');
  expect(managerPrompt).toContain('repositoryIdentity');
  expect(managerPrompt).toContain('homelab check --placement --json');
  expect(managerPrompt).not.toMatch(/environmentId="[^"]+"/);
  expect(managerPrompt.endsWith('on this manager thread and stop.')).toBe(true);
  expect(managerPrompt).toContain('This sweep needs no local checkout');
  expect(managerPrompt).not.toContain('gh repo view');
  expect(managerPrompt).toContain('--repo "$REPO"');
});

test('a failed worker blocks its provider even after the thread is settled (regression: factory-relaunches-on-broken-provider)', () => {
  const config = managerConfig(JSON.parse(readFileSync(FILE, 'utf8')));
  expect(config).not.toBeNull();
  if (config === null) return;
  const { managerPrompt } = config;
  expect(managerPrompt).toContain('(settled and unsettled alike)');
  expect(managerPrompt).toContain(
    'within the last 90 minutes has status `failed`'
  );
  expect(managerPrompt).toContain('Apply this rule mechanically');
  expect(managerPrompt).toContain('Settling a thread does not clear a block');
  expect(managerPrompt).not.toContain('Any other failure does not block it');
  expect(managerPrompt).not.toContain('newest `Factory ·` thread');
});

test('a worker with a broken shell marks itself unfit instead of working around it (regression: factory-worker-broken-shell)', () => {
  const config = managerConfig(JSON.parse(readFileSync(FILE, 'utf8')));
  expect(config).not.toBeNull();
  if (config === null) return;
  const { managerPrompt } = config;
  expect(managerPrompt).toContain('git rev-parse HEAD && gh auth status');
  expect(managerPrompt).toContain('`Factory · unfit ·`');
  expect(managerPrompt).toContain(
    'Do not delegate the task to another provider or model to get around a broken tool'
  );
  const steps = managerPrompt.split(
    '`message`, with the Worker preflight as its step 0:'
  );
  expect(steps.length).toBe(3);
});

test('an item that keeps failing moves to another provider and then rests (regression: factory-item-churn)', () => {
  const config = managerConfig(JSON.parse(readFileSync(FILE, 'utf8')));
  expect(config).not.toBeNull();
  if (config === null) return;
  const { managerPrompt } = config;
  expect(managerPrompt).toContain('Retry budget:');
  expect(managerPrompt).toContain(
    'launch that item on a candidate other than the one that last failed it'
  );
  expect(managerPrompt).toContain('At 3 or more, skip that item this sweep');
});

test('a broken shell or a usage limit does not skip the item (regression: factory-infra-failure-skips-item)', () => {
  const config = managerConfig(JSON.parse(readFileSync(FILE, 'utf8')));
  expect(config).not.toBeNull();
  if (config === null) return;
  const { managerPrompt } = config;
  expect(managerPrompt).toContain(
    'does not count, so a broken shell or a usage limit cannot skip the item'
  );
  expect(managerPrompt).toContain(
    'blocks that provider on every worker machine'
  );
  expect(managerPrompt).toContain('itemCount is at least 15');
  expect(managerPrompt).toContain(
    'displayName is Antigravity, model `gemini-4-neon`'
  );
  expect(managerPrompt).toContain(
    'If every candidate is disabled or blocked, launch no workers this sweep.'
  );
});

test('a launch on a provider without usage is checked and moved to the next candidate at once (regression: factory-launches-on-provider-without-usage)', () => {
  const config = managerConfig(JSON.parse(readFileSync(FILE, 'utf8')));
  expect(config).not.toBeNull();
  if (config === null) return;
  const { managerPrompt } = config;
  expect(managerPrompt).toContain(
    'Launch check, after every `t3_thread_launch`'
  );
  expect(managerPrompt).toContain('any item has type `error`');
  expect(managerPrompt).toContain(
    'launch the same item once on the next unblocked candidate'
  );
  expect(managerPrompt).toContain(
    'by resuming it, sending it a message, or calling `t3_thread_configure`'
  );
  expect(managerPrompt).toContain(
    'so no item waits on a provider that has no usage'
  );
  expect(managerPrompt).not.toContain(
    'Do not relaunch the same PR or issue on another candidate in this sweep.'
  );
});

test('a worker that only watches its PR uses no slot (regression: factory-slots-held-by-ci-waits)', () => {
  const config = managerConfig(JSON.parse(readFileSync(FILE, 'utf8')));
  expect(config).not.toBeNull();
  if (config === null) return;
  const { managerPrompt } = config;
  const fleetCap = Number(
    /Total fleet cap: (\d+) busy/.exec(managerPrompt)?.[1]
  );
  expect(fleetCap).toBe(10);
  expect(managerPrompt).toContain('maxBusy if given (at most 4), otherwise 2');
  expect(managerPrompt).toContain(
    `While under the fleet cap (${fleetCap} busy;`
  );
  expect(managerPrompt).not.toContain('maxActive');
  expect(managerPrompt).toContain('is parked: it still owns its PR and issues');
  expect(managerPrompt).toContain('`pull-request-watch:`');
});

test('only the merge lane updates PRs that are behind main (regression: factory-merge-order-thrash)', () => {
  const config = managerConfig(JSON.parse(readFileSync(FILE, 'utf8')));
  expect(config).not.toBeNull();
  if (config === null) return;
  const { managerPrompt } = config;
  expect(managerPrompt).toContain('scripts/factory-merge-lane.ts');
  const inputDigest = createHash('sha256')
    .update(readFileSync(join(import.meta.dirname, 'factory-lane-input.ts')))
    .digest('hex');
  expect(managerPrompt).toContain(
    `echo "${inputDigest}  $d/factory-lane-input.ts" | shasum -a 256 -c - >/dev/null;`
  );
  const digest = createHash('sha256')
    .update(readFileSync(join(import.meta.dirname, 'factory-merge-lane.ts')))
    .digest('hex');
  expect(managerPrompt).toContain(
    `echo "${digest}  $d/lane.ts" | shasum -a 256 -c - >/dev/null; bun "$d/lane.ts" "$REPO"`
  );
  expect(managerPrompt).toContain(
    'run this fixed command exactly once per sweep'
  );
  expect(managerPrompt).toContain(
    'Never merge a PR or run `gh pr update-branch` yourself'
  );
  expect(managerPrompt.split('never run `gh pr update-branch`').length).toBe(3);
  expect(managerPrompt).not.toContain('lowest-numbered');
});

test('no worker thread stays parked on a PR that cannot wake it (regression: factory-parked-threads-never-end)', () => {
  const config = managerConfig(JSON.parse(readFileSync(FILE, 'utf8')));
  expect(config).not.toBeNull();
  if (config === null) return;
  const { managerPrompt } = config;
  expect(
    managerPrompt.split(
      'your work is done even though the PR is not merged yet'
    ).length
  ).toBe(3);
  expect(managerPrompt).toContain('listed in `queued` or `held`');
  expect(managerPrompt).toContain('more than 20 minutes old');
  expect(managerPrompt).toContain(
    'unwatch_pull_request({ environmentId, threadId, url })'
  );
  expect(managerPrompt).toContain(
    'A thread titled `· queued ·` finished its work and never counts.'
  );
  expect(managerPrompt).toContain('held and draft PRs do not count');
});

test('a worker that gives up counts against the retry budget (regression: factory-gave-up-relaunch-loop)', () => {
  const config = managerConfig(JSON.parse(readFileSync(FILE, 'utf8')));
  expect(config).not.toBeNull();
  if (config === null) return;
  const { managerPrompt } = config;
  expect(managerPrompt).toContain('A `completed` thread also counts');
  expect(managerPrompt).toContain(
    'the last assistant message of the newest counted thread'
  );
  expect(managerPrompt).toContain('Name every skipped item');
});

test('a provider block ends on recovery or at the stated quota reset (regression: factory-idle-after-quota-reset)', () => {
  const config = managerConfig(JSON.parse(readFileSync(FILE, 'utf8')));
  expect(config).not.toBeNull();
  if (config === null) return;
  const { managerPrompt } = config;
  expect(managerPrompt).toContain('(a) Recovery:');
  expect(managerPrompt).toContain('(b) Quota reset:');
  expect(managerPrompt).toContain(
    'A stated reset never makes a block longer than 90 minutes.'
  );
});

test('related issues share one worker and one PR', () => {
  const config = managerConfig(JSON.parse(readFileSync(FILE, 'utf8')));
  expect(config).not.toBeNull();
  if (config === null) return;
  const { managerPrompt } = config;
  expect(managerPrompt).toContain('code scanning alerts for the same file');
  expect(managerPrompt).toContain('a separate `Fixes #<N>` line for each');
});

test('a ready PR is merged directly when auto-merge does not fire (regression: factory-clean-pr-never-merges)', () => {
  const config = managerConfig(JSON.parse(readFileSync(FILE, 'utf8')));
  expect(config).not.toBeNull();
  if (config === null) return;
  const { managerPrompt } = config;
  expect(managerPrompt).toContain(
    'It merges one ready PR pinned to its head commit'
  );
  expect(managerPrompt).toContain('never use `--admin`');
});

test('both issue and PR workers leave SLO closure to verified recovery', () => {
  const config = managerConfig(JSON.parse(readFileSync(FILE, 'utf8')));
  const prompt = config?.managerPrompt ?? '';
  expect(prompt).toContain(
    'exclude completed workers whose SLO repair PR merged'
  );
  expect(prompt.split('armed squash headline and message')).toHaveLength(4);
  expect(prompt).toContain('Only Health may close');
  expect(prompt.split('Before any merge or auto-merge')).toHaveLength(4);
  expect(prompt.indexOf('Disable unsafe auto-merge')).toBeGreaterThan(0);
  expect(prompt.indexOf('Disable unsafe auto-merge')).toBeLessThan(
    prompt.indexOf('Merge lane:')
  );
  expect(prompt).toContain(
    'Skip without charging retries after a merged repair'
  );
  for (const message of config?.managerPrompt
    .split('`message`, with the Worker preflight as its step 0:')
    .slice(1) ?? []) {
    expect(message).toContain('slo-failure');
    expect(message).toContain('Refs #<N>');
    expect(message).not.toContain('close it if not');
  }
});

test('factory pause discovery is independent of the bounded work list', () => {
  const prompt =
    managerConfig(JSON.parse(readFileSync(FILE, 'utf8')))?.managerPrompt ?? '';
  const pause = prompt.indexOf(
    'gh issue list --repo "$REPO" --state open --label factory-paused --limit 1 --json number'
  );
  expect(pause).toBeGreaterThan(0);
  expect(pause).toBeLessThan(prompt.indexOf('gh pr list'));
  expect(prompt).toContain('successful empty array');
});

test('the manager starts monitors GitHub did not schedule (regression: slo-incidents-wait-a-day-for-health)', () => {
  const prompt =
    managerConfig(JSON.parse(readFileSync(FILE, 'utf8')))?.managerPrompt ?? '';
  const command =
    /`(for w in ci-watchdog\.yml slo-watch\.yml exploratory-testing-health\.yml;[^`]+)`/.exec(
      prompt
    )?.[1];
  expect(command).toBeDefined();
  const nowMs = Date.parse('2026-12-21T23:00:00Z');
  const dispatched = (startedSecondsAgo: number | null) => {
    const runs =
      startedSecondsAgo === null
        ? []
        : [
            {
              created_at: `${new Date(nowMs - startedSecondsAgo * 1000)
                .toISOString()
                .slice(0, 19)}Z`,
            },
          ];
    const gh = `gh() { if [ "$1" = api ]; then printf '%s' "$RUNS" | jq -r "\${4/now/$NOW}"; else echo "$*"; fi; }`;
    const result = spawnSync('bash', ['-c', `${gh}\n${command ?? 'false'}`], {
      encoding: 'utf8',
      env: {
        ...process.env,
        REPO: 'o/r',
        NOW: String(nowMs / 1000),
        RUNS: JSON.stringify({ workflow_runs: runs }),
      },
    });
    return result.stdout.trim().split('\n').filter(Boolean);
  };
  const monitors = [
    'workflow run ci-watchdog.yml --repo o/r --ref main',
    'workflow run slo-watch.yml --repo o/r --ref main',
    'workflow run exploratory-testing-health.yml --repo o/r --ref main',
  ];
  expect(dispatched(1900)).toEqual(monitors);
  expect(dispatched(null)).toEqual(monitors);
  expect(dispatched(1700)).toEqual([]);
});

test('a worker learns from the repository, not from the issue, how to fix an exploratory finding', () => {
  const prompt =
    managerConfig(JSON.parse(readFileSync(FILE, 'utf8')))?.managerPrompt ?? '';
  const guidance = prompt
    .split('\n')
    .find((line) => line.includes('`source:exploratory-testing`'));
  expect(guidance).toContain('docs/EXPLORATORY_AND_REGRESSION_TESTING.md');
  expect(guidance).toContain('bun run exploratory replay --issue <N>');
  expect(guidance).toContain('bun run regression promote --issue <N>');
  expect(guidance).toContain(
    'never make it pass by weakening an invariant, generator, fault or replay'
  );
});

test('every dispatch uses the pinned admission gate, including retries', () => {
  const prompt =
    managerConfig(JSON.parse(readFileSync(FILE, 'utf8')))?.managerPrompt ?? '';
  expect(prompt).not.toContain('Do NOT skip a Linux machine');
  expect(prompt).not.toContain('launch the remaining items');
  expect(prompt).toContain('allProjects: true, includeSubagents: true');
  expect(prompt.split('reserve through step 2')).toHaveLength(4);
  const digest = createHash('sha256')
    .update(readFileSync(join(import.meta.dirname, 'factory-admission.ts')))
    .digest('hex');
  expect(prompt).toContain(digest + '  $d/admit.ts');
  const leaseDigest = createHash('sha256')
    .update(readFileSync(join(import.meta.dirname, 'local-verify-lease.ts')))
    .digest('hex');
  expect(prompt).toContain(leaseDigest + '  $d/local-verify-lease.ts');
});

test('owner-only PlanetScale dashboard issues are not dispatched to workers (regression: factory-dispatches-owner-only-planetscale-issues)', () => {
  const prompt =
    managerConfig(JSON.parse(readFileSync(FILE, 'utf8')))?.managerPrompt ?? '';
  const stepFour = prompt
    .split('\n')
    .find((line) => line.startsWith('4. Resolve open issues'));
  expect(stepFour).toContain(
    'skip `planetscale-insight` issues without `agent-ready`'
  );
});
