import { expect, test } from 'bun:test';
import {
  evaluateFactoryPolicy,
  type FactoryPolicyInput,
  type ModelSelectionInput,
  type ProviderSample,
  parseFactoryPolicyInput,
  parseModelSelectionInput,
  parseResetDurationMs,
  selectFactoryModel,
  type ThreadSample,
} from './factory-model-selection';

const NOW = Date.parse('2026-12-25T18:00:00Z');
const MIN = 60_000;

function provider(
  instanceId: string,
  models: readonly string[],
  extra: Partial<ProviderSample> = {}
): ProviderSample {
  return {
    instanceId,
    displayName: instanceId,
    canRunChildTask: true,
    constraints: [],
    models,
    ...extra,
  };
}

const grok = provider(
  'grok_2',
  ['grok-4.7-build-fast', 'grok-4.7-build', 'grok-4.7'],
  { displayName: 'Grok Build' }
);
const claude = provider(
  'claude_bjvouga',
  ['claude-sonnet-5-6', 'claude-sonnet-5-5', 'claude-opus-5-6'],
  { displayName: 'Claude — bjvouga@gmail.com' }
);
const antigravity = provider(
  'antigravity_2',
  ['gemini-4-neon', 'gemini-4-carbon', 'claude-sonnet-5-5'],
  { displayName: 'Antigravity — bjvouga@gmail.com' }
);
const ALL = [grok, claude, antigravity];

function input(
  partial: Partial<ModelSelectionInput> = {}
): ModelSelectionInput {
  return { providers: ALL, blocked: [], ...partial };
}

function thread(
  threadId: string,
  title: string,
  status: string,
  extra: Partial<ThreadSample> = {}
): ThreadSample {
  return {
    environmentId: 'env-a',
    threadId,
    title,
    status,
    providerInstanceId: 'grok_2',
    createdAtMs: NOW - 20 * MIN,
    updatedAtMs: NOW - 10 * MIN,
    itemCount: 20,
    hasPullRequest: false,
    ...extra,
  };
}

function item(
  number: number,
  extra: Partial<{
    hasActiveThread: boolean;
    hasMergingPr: boolean;
    sloRepairMerged: boolean;
  }> = {}
) {
  return {
    number,
    hasActiveThread: false,
    hasMergingPr: false,
    sloRepairMerged: false,
    ...extra,
  };
}

function policy(partial: Partial<FactoryPolicyInput> = {}) {
  return evaluateFactoryPolicy({
    nowMs: NOW,
    workers: [
      { environmentId: 'env-a', providers: ALL },
      { environmentId: 'env-b', providers: ALL },
    ],
    threads: [],
    items: [],
    sweepBlocked: [],
    quotaErrors: [],
    ...partial,
  });
}

test('prefers Grok by family and selects highest version and tier dynamically', () => {
  expect(selectFactoryModel(input())).toEqual({
    decision: 'launch',
    instanceId: 'grok_2',
    model: 'grok-4.7-build-fast',
  });
  const cursorGrok = provider(
    'cursor',
    ['default', 'grok-4.6', 'grok-4.7', 'claude-opus-5-6'],
    { displayName: 'Grok Build — crvouga@gmail.com' }
  );
  expect(
    selectFactoryModel(input({ providers: [cursorGrok, claude, antigravity] }))
  ).toEqual({ decision: 'launch', instanceId: 'cursor', model: 'grok-4.7' });
  const newerGrok = { ...grok, models: ['grok-4.7-build-fast', 'grok-5.0'] };
  expect(selectFactoryModel(input({ providers: [newerGrok] }))).toEqual({
    decision: 'launch',
    instanceId: 'grok_2',
    model: 'grok-5.0',
  });
});

test('a blocked preferred provider falls through to newest sonnet then neon', () => {
  expect(selectFactoryModel(input({ blocked: ['grok_2'] }))).toEqual({
    decision: 'launch',
    instanceId: 'claude_bjvouga',
    model: 'claude-sonnet-5-6',
  });
  expect(
    selectFactoryModel(input({ blocked: ['grok_2', 'claude_bjvouga'] }))
  ).toEqual({
    decision: 'launch',
    instanceId: 'antigravity_2',
    model: 'gemini-4-neon',
  });
});

test('a family with no matching model falls through instead of inventing one', () => {
  const wrongModels = { ...grok, models: ['default', 'composer-2.5'] };
  expect(
    selectFactoryModel(input({ providers: [wrongModels, claude, antigravity] }))
  ).toEqual({
    decision: 'launch',
    instanceId: 'claude_bjvouga',
    model: 'claude-sonnet-5-6',
  });
});

test('preferred instance wins within a family, then instance id order is deterministic', () => {
  const otherGrok = provider('grok_9', ['grok-4.7-build-fast'], {
    displayName: 'Grok',
  });
  expect(selectFactoryModel(input({ providers: [otherGrok, grok] }))).toEqual(
    expect.objectContaining({ instanceId: 'grok_2' })
  );
  expect(selectFactoryModel(input({ providers: [otherGrok] }))).toEqual(
    expect.objectContaining({ instanceId: 'grok_9' })
  );
});

test('disabled, non-child, denied and excluded providers are skipped', () => {
  expect(
    selectFactoryModel(
      input({
        providers: [
          { ...grok, constraints: ['Provider instance is disabled.'] },
          { ...claude, canRunChildTask: false },
          antigravity,
        ],
      })
    )
  ).toEqual(expect.objectContaining({ instanceId: 'antigravity_2' }));
  const codex = provider('codex_2', ['gpt-6.3-astra']);
  const personal = provider('claudeAgent', ['claude-sonnet-5-6'], {
    displayName: 'Claude — crvouga@gmail.com',
  });
  expect(
    selectFactoryModel(input({ providers: [codex, personal, antigravity] }))
  ).toEqual(expect.objectContaining({ instanceId: 'antigravity_2' }));
  expect(
    selectFactoryModel(
      input({ providers: [claude], excludeInstanceId: 'claude_bjvouga' })
    )
  ).toEqual({ decision: 'none' });
});

test('parses literal orchestrator_capabilities provider objects and rejects malformed input', () => {
  const parsed = parseModelSelectionInput({
    providers: [
      {
        providerInstanceId: 'cursor',
        displayName: 'Grok Build — crvouga@gmail.com',
        canRunChildTask: true,
        constraints: [],
        models: [{ id: 'default' }, { id: 'grok-4.7' }],
      },
    ],
    blocked: [],
  });
  expect(selectFactoryModel(parsed)).toEqual({
    decision: 'launch',
    instanceId: 'cursor',
    model: 'grok-4.7',
  });
  expect(() => parseModelSelectionInput({})).toThrow();
  expect(() =>
    parseModelSelectionInput({ providers: [{ instanceId: 'x' }], blocked: [] })
  ).toThrow();
  expect(() =>
    parseFactoryPolicyInput(
      {
        workers: [{ environmentId: 'a', providers: [] }],
        threads: [
          {
            environmentId: 'a',
            threadId: 't',
            title: 123,
            status: 'failed',
            itemCount: 1,
            createdAt: NOW,
            updatedAt: NOW,
          },
        ],
      },
      NOW
    )
  ).toThrow();
});

test('parses quota reset durations across hour, minute and second formats', () => {
  expect(parseResetDurationMs('Rate limit exceeded. Resets in 2h2m')).toBe(
    122 * MIN
  );
  expect(parseResetDurationMs('resets in 12h 57m')).toBe(777 * MIN);
  expect(parseResetDurationMs('Resets in 45m')).toBe(45 * MIN);
  expect(parseResetDurationMs('resets in 30s')).toBe(30_000);
  expect(parseResetDurationMs('Internal error')).toBeNull();
});

test('blocks providers locally on normal failure and globally on unfit or short no-PR failure', () => {
  const localFail = policy({
    threads: [
      thread('t-local', 'Factory · #10 · bug', 'failed', { itemCount: 25 }),
    ],
  });
  expect(localFail.blockedByWorker['env-a']).toEqual(['grok_2']);
  expect(localFail.blockedByWorker['env-b']).toEqual([]);

  const shortFail = policy({
    threads: [
      thread('t-short', 'Factory · #10 · bug', 'failed', {
        itemCount: 4,
        hasPullRequest: false,
      }),
    ],
  });
  expect(shortFail.blockedByWorker['env-a']).toEqual(['grok_2']);
  expect(shortFail.blockedByWorker['env-b']).toEqual(['grok_2']);

  const unfit = policy({
    threads: [
      thread('t-unfit', 'Factory · unfit · #10 · bug', 'completed', {
        itemCount: 3,
      }),
    ],
  });
  expect(unfit.blockedByWorker['env-a']).toEqual(['grok_2']);
  expect(unfit.blockedByWorker['env-b']).toEqual(['grok_2']);
});

test('recovery clears a failed provider block early, but never clears unfit', () => {
  const recovered = policy({
    threads: [
      thread('t-fail', 'Factory · #10 · bug', 'failed', {
        updatedAtMs: NOW - 40 * MIN,
        itemCount: 4,
      }),
      thread('t-ok', 'Factory · #11 · other', 'running', {
        environmentId: 'env-b',
        createdAtMs: NOW - 30 * MIN,
        updatedAtMs: NOW - 5 * MIN,
        itemCount: 15,
      }),
    ],
  });
  expect(recovered.blockedByWorker['env-a']).toEqual([]);
  expect(recovered.blockedByWorker['env-b']).toEqual([]);

  const unfitStillBlocked = policy({
    threads: [
      thread('t-unfit', 'Factory · unfit · #10 · bug', 'completed', {
        updatedAtMs: NOW - 40 * MIN,
        itemCount: 3,
      }),
      thread('t-ok', 'Factory · #11 · other', 'running', {
        createdAtMs: NOW - 30 * MIN,
        updatedAtMs: NOW - 5 * MIN,
        itemCount: 20,
      }),
    ],
  });
  expect(unfitStillBlocked.blockedByWorker['env-a']).toEqual(['grok_2']);
});

function allCandidatesBlockedThreads(): readonly ThreadSample[] {
  return [
    thread('t-grok', 'Factory · #10 · a', 'failed', {
      providerInstanceId: 'grok_2',
      createdAtMs: NOW - 45 * MIN,
      updatedAtMs: NOW - 40 * MIN,
      itemCount: 2,
    }),
    thread('t-claude', 'Factory · #11 · b', 'failed', {
      providerInstanceId: 'claude_bjvouga',
      createdAtMs: NOW - 35 * MIN,
      updatedAtMs: NOW - 30 * MIN,
      itemCount: 2,
    }),
    thread('t-anti', 'Factory · #12 · c', 'failed', {
      providerInstanceId: 'antigravity_2',
      createdAtMs: NOW - 25 * MIN,
      updatedAtMs: NOW - 20 * MIN,
      itemCount: 2,
    }),
  ];
}

test('requests quota inspection only when all candidates are blocked, and honors reset time', () => {
  const blockedThreads = allCandidatesBlockedThreads();
  const first = policy({ threads: blockedThreads });
  expect(first.workers['env-a']?.eligible).toBe(false);
  expect(first.quotaCheckNeeded.map((t) => t.threadId).sort()).toEqual([
    't-anti',
    't-claude',
    't-grok',
  ]);

  const afterReset = policy({
    threads: blockedThreads,
    quotaErrors: [
      {
        providerInstanceId: 'grok_2',
        errorAtMs: NOW - 40 * MIN,
        errorText: 'Usage limit reached. Resets in 30m',
      },
      {
        providerInstanceId: 'claude_bjvouga',
        errorAtMs: NOW - 30 * MIN,
        errorText: 'Usage limit reached. Resets in 5h',
      },
    ],
  });
  expect(afterReset.blockedByWorker['env-a']).toEqual([
    'antigravity_2',
    'claude_bjvouga',
  ]);
  expect(afterReset.workers['env-a']?.modelSelection).toEqual({
    decision: 'launch',
    instanceId: 'grok_2',
    model: 'grok-4.7-build-fast',
  });
  expect(afterReset.quotaCheckNeeded).toEqual([]);
});

test('an older quota reset never clears a newer failure on the same provider', () => {
  const result = policy({
    threads: [
      ...allCandidatesBlockedThreads(),
      thread('t-grok-2', 'Factory · #13 · d', 'failed', {
        createdAtMs: NOW - 5 * MIN,
        updatedAtMs: NOW - 4 * MIN,
        itemCount: 2,
      }),
    ],
    quotaErrors: [
      {
        providerInstanceId: 'grok_2',
        errorAtMs: NOW - 40 * MIN,
        errorText: 'Resets in 30m',
      },
    ],
  });
  expect(result.blockedByWorker['env-a']).toContain('grok_2');
});

test('retry budget excludes infra, queued, prefix-mismatch, and merged-SLO threads, and rotates on give-up', () => {
  const result = policy({
    threads: [
      thread('t-unfit', 'Factory · unfit · #42 · bug', 'completed', {
        updatedAtMs: NOW - 120 * MIN,
        itemCount: 2,
      }),
      thread('t-short-fail', 'Factory · #42 · bug', 'failed', {
        providerInstanceId: 'claude_bjvouga',
        updatedAtMs: NOW - 110 * MIN,
        itemCount: 5,
      }),
      thread('t-queued', 'Factory · queued · #42 · bug', 'completed', {
        providerInstanceId: 'antigravity_2',
        updatedAtMs: NOW - 105 * MIN,
        itemCount: 40,
      }),
      thread('t-prefix', 'Factory · #420 · other', 'failed', {
        updatedAtMs: NOW - 100 * MIN,
        itemCount: 30,
      }),
      thread('t-giveup', 'Factory · #42 · bug', 'completed', {
        updatedAtMs: NOW - 95 * MIN,
        itemCount: 22,
      }),
      thread('t-slo-done', 'Factory · #99 · slo', 'completed', {
        updatedAtMs: NOW - 95 * MIN,
        itemCount: 25,
      }),
    ],
    items: [item(42), item(99, { sloRepairMerged: true })],
  });
  expect(result.items['42']).toEqual({
    countedFailures: 1,
    skip: false,
    excludeInstanceId: 'grok_2',
    newestCountedThread: { environmentId: 'env-a', threadId: 't-giveup' },
    modelByWorker: {
      'env-a': {
        decision: 'launch',
        instanceId: 'claude_bjvouga',
        model: 'claude-sonnet-5-6',
      },
      'env-b': {
        decision: 'launch',
        instanceId: 'claude_bjvouga',
        model: 'claude-sonnet-5-6',
      },
    },
  });
  expect(result.items['99']?.countedFailures).toBe(0);
  expect(result.items['99']?.skip).toBe(true);
  expect(result.items['99']?.modelByWorker['env-a']).toEqual({
    decision: 'none',
  });
});

test('a merged SLO repair pauses dispatch instead of relaunching every sweep (regression: factory-slo-relaunch-loop)', () => {
  const result = policy({
    items: [
      item(3313, { sloRepairMerged: true }),
      item(3314, { sloRepairMerged: false }),
    ],
  });
  expect(result.items['3313']?.skip).toBe(true);
  expect(result.items['3313']?.modelByWorker['env-a']).toEqual({
    decision: 'none',
  });
  expect(result.items['3314']?.skip).toBe(false);
  expect(result.items['3314']?.modelByWorker['env-a']?.decision).toBe('launch');
});

test('retry budget skips items with three or more counted failures in 6 hours', () => {
  const result = policy({
    threads: [
      thread('t-1', 'Factory · #77 · hard', 'failed', {
        providerInstanceId: 'grok_2',
        updatedAtMs: NOW - 200 * MIN,
        itemCount: 25,
      }),
      thread('t-2', 'Factory · #77 · hard', 'failed', {
        providerInstanceId: 'claude_bjvouga',
        updatedAtMs: NOW - 150 * MIN,
        itemCount: 20,
      }),
      thread('t-3', 'Factory · #77 · hard', 'completed', {
        providerInstanceId: 'antigravity_2',
        updatedAtMs: NOW - 100 * MIN,
        itemCount: 18,
      }),
    ],
    items: [item(77)],
  });
  expect(result.items['77']?.countedFailures).toBe(3);
  expect(result.items['77']?.skip).toBe(true);
  expect(result.items['77']?.modelByWorker['env-a']).toEqual({
    decision: 'none',
  });
});
