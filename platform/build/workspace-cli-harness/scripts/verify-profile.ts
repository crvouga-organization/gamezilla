// @io-wall-ok environment
const PROFILE_ENV = 'VERIFY_PROFILE';

export type VerifyProfileName = 'release' | 'nightly';

export type VerifyProfile = {
  readonly name: VerifyProfileName;
  readonly env: Readonly<Record<string, string>>;
  readonly reports: boolean;
  readonly taskBudgetScale: number;
  readonly deadlineSeconds: {
    readonly ci: number;
    readonly local: number;
  } | null;
  readonly continueAfterFailure: boolean;
};

export const NIGHTLY_JOB_MINUTES = 45;
const SHARD_DEADLINE_SECONDS = 2280;

const PROFILES: Readonly<Record<VerifyProfileName, VerifyProfile>> = {
  release: {
    name: 'release',
    env: {},
    reports: false,
    taskBudgetScale: 1,
    deadlineSeconds: null,
    continueAfterFailure: false,
  },
  nightly: {
    name: 'nightly',
    env: {
      QUINT_REPLAY_TRACES: 'all',
      PBT_NUM_RUNS: '200',
      HARNESS_FUZZ_SEEDS: '2',
    },
    reports: true,
    taskBudgetScale: 4,
    deadlineSeconds: { ci: 32 * 60, local: 21_600 },
    continueAfterFailure: true,
  },
};

export type NightlySuite = {
  readonly summary: string;
  readonly tasks: readonly string[];
  readonly deadlineSeconds: number;
  readonly shards: number;
  readonly nightlyScope: 'whole' | 'rotating';
  readonly workflow: 'verify-nightly.yml' | 'verify-nightly-visual.yml';
  readonly depth?: VerifyProfileName;
};

const STORYBOOK_MCP_TEST = '@product/storybook-harness#storybook:mcp:test';

export const NIGHTLY_SUITES = {
  random: {
    summary:
      'Randomized hunting: fresh-seed property runs and the determinism fuzz',
    tasks: ['//#task:test:pbt:random', '@apps/stack#test:fuzz'],
    deadlineSeconds: SHARD_DEADLINE_SECONDS,
    shards: 4,
    nightlyScope: 'whole',
    workflow: 'verify-nightly.yml',
  },
  browser: {
    summary:
      'Every spec suite in real browsers against a booted localhost stack, four rotating partitions a night',
    tasks: ['@apps/stack#test:stack'],
    deadlineSeconds: SHARD_DEADLINE_SECONDS,
    shards: 4,
    nightlyScope: 'rotating',
    workflow: 'verify-nightly.yml',
  },
  visual: {
    summary: 'Every Storybook story rendered and tested in a real browser',
    tasks: [
      '@product/storybook-harness#storybook:partition',
      STORYBOOK_MCP_TEST,
    ],
    deadlineSeconds: SHARD_DEADLINE_SECONDS,
    shards: 12,
    nightlyScope: 'whole',
    workflow: 'verify-nightly-visual.yml',
  },
  coverage: {
    summary: 'Unit coverage, scripted mutants and formal verification',
    tasks: [
      '//#task:verify:coverage',
      '@platform/db-indexes-shared#mutants',
      '@platform/sync-engine-harness#mutation-evidence',
      '@platform/sync-engine-harness#formal-nightly',
      '@platform/room-formal-harness#formal-nightly',
      '@product/billing-harness#formal-nightly',
      '@platform/db-indexes-formal-harness#formal-nightly',
    ],
    deadlineSeconds: SHARD_DEADLINE_SECONDS,
    shards: 2,
    nightlyScope: 'whole',
    workflow: 'verify-nightly.yml',
    depth: 'release',
  },
  performance: {
    summary:
      'Hot-path benchmarks, the production Lighthouse audit and the widest schema model',
    tasks: [
      '@platform/room-harness#bench',
      '@platform/room-formal-harness#bench',
      '@platform/sync-engine-harness#bench',
      '@product/pong-harness#bench',
      '@platform/sql-shared#perf',
      '@apps/stack#lighthouse',
      '@platform/db-schema-harness#formal-nightly',
    ],
    deadlineSeconds: 1800,
    shards: 1,
    nightlyScope: 'whole',
    workflow: 'verify-nightly.yml',
  },
} as const satisfies Readonly<Record<string, NightlySuite>>;

type NightlySuiteName = keyof typeof NIGHTLY_SUITES;

const GATE_AGGREGATOR = 'verify';
const NIGHTLY_AGGREGATOR = 'verify-nightly';

function isProfileName(value: string): value is VerifyProfileName {
  return Object.hasOwn(PROFILES, value);
}

function isSuiteName(value: string): value is NightlySuiteName {
  return Object.hasOwn(NIGHTLY_SUITES, value);
}

export function activeProfile(
  env: NodeJS.ProcessEnv = process.env
): VerifyProfile {
  const name = env[PROFILE_ENV]?.trim() || 'release';
  if (!isProfileName(name))
    throw new Error(
      `${PROFILE_ENV}=${name} is not a verification profile (${Object.keys(PROFILES).join(', ')})`
    );
  if (name === 'release' && env['VERIFY_KEEP_GOING'] === '1')
    return { ...PROFILES.release, continueAfterFailure: true };
  return PROFILES[name];
}

function coverageTasksForShard(shard: string | undefined): readonly string[] {
  if (!shard) return NIGHTLY_SUITES.coverage.tasks;
  if (shard === '1/2')
    return NIGHTLY_SUITES.coverage.tasks.filter((task) =>
      task.endsWith('#formal-nightly')
    );
  if (shard === '2/2')
    return NIGHTLY_SUITES.coverage.tasks.filter(
      (task) => !task.endsWith('#formal-nightly')
    );
  throw new Error(`Unexpected coverage shard: ${shard}`);
}

export function verifyAggregatorTasks(
  arg: string,
  gateTasks: readonly string[],
  storybookShard?: string,
  nightlyShard?: string
): readonly string[] | null {
  if (arg === GATE_AGGREGATOR) return gateTasks;
  if (arg === NIGHTLY_AGGREGATOR)
    return [
      ...gateTasks,
      ...Object.values(NIGHTLY_SUITES).flatMap((suite) => suite.tasks),
    ];
  if (!arg.startsWith(`${NIGHTLY_AGGREGATOR}:`)) return null;
  const suite = arg.slice(NIGHTLY_AGGREGATOR.length + 1);
  if (!isSuiteName(suite))
    throw new Error(
      `${arg} is not a nightly suite (${Object.keys(NIGHTLY_SUITES).join(', ')})`
    );
  if (suite === 'visual' && storybookShard && !storybookShard.startsWith('1/'))
    return NIGHTLY_SUITES.visual.tasks.filter(
      (task) => task !== STORYBOOK_MCP_TEST
    );
  if (suite === 'coverage') return coverageTasksForShard(nightlyShard);
  return NIGHTLY_SUITES[suite].tasks;
}

export function localVerifyArgs(
  args: readonly string[],
  env: NodeJS.ProcessEnv = process.env
): string[] {
  if (activeProfile(env).name !== 'nightly') return [GATE_AGGREGATOR, ...args];
  const groups = args.filter((arg) => arg === 'gate' || isSuiteName(arg));
  const rest = args.filter((arg) => !groups.includes(arg));
  if (groups.length === 0) return [NIGHTLY_AGGREGATOR, ...rest];
  return [
    ...groups.map((group) =>
      group === 'gate' ? GATE_AGGREGATOR : `${NIGHTLY_AGGREGATOR}:${group}`
    ),
    ...rest,
  ];
}

function suiteOfAggregator(arg: string): NightlySuite | null {
  if (!arg.startsWith(`${NIGHTLY_AGGREGATOR}:`)) return null;
  const suite = arg.slice(NIGHTLY_AGGREGATOR.length + 1);
  return isSuiteName(suite) ? NIGHTLY_SUITES[suite] : null;
}

export function suiteDeadlineSeconds(args: readonly string[]): number | null {
  const deadlines = args.flatMap((arg) => {
    const suite = suiteOfAggregator(arg);
    return suite === null ? [] : [suite.deadlineSeconds];
  });
  return deadlines.length === 0 ? null : Math.max(...deadlines);
}

export function suiteTaskBudgetSeconds(taskId: string): number | null {
  const suite = Object.values<NightlySuite>(NIGHTLY_SUITES).find((candidate) =>
    candidate.tasks.includes(taskId)
  );
  return suite?.deadlineSeconds ?? null;
}

function depthProfile(
  env: NodeJS.ProcessEnv,
  args: readonly string[]
): VerifyProfile {
  const suites = args.flatMap((arg) => suiteOfAggregator(arg) ?? []);
  return suites.length > 0 && suites.every((suite) => suite.depth === 'release')
    ? PROFILES.release
    : activeProfile(env);
}

export function applyProfileEnv(
  env: NodeJS.ProcessEnv,
  args: readonly string[] = []
): void {
  for (const [name, value] of Object.entries(depthProfile(env, args).env))
    if ((env[name]?.trim() ?? '') === '') env[name] = value;
}

export function profileDeadlineSeconds(
  env: NodeJS.ProcessEnv,
  ci: boolean
): number | null {
  const deadline = activeProfile(env).deadlineSeconds;
  if (deadline === null) return null;
  return ci ? deadline.ci : deadline.local;
}

export function profileBudgetSeconds(
  seconds: number,
  env: NodeJS.ProcessEnv = process.env
): number {
  return seconds * activeProfile(env).taskBudgetScale;
}

export function profileManifest(env: NodeJS.ProcessEnv): {
  readonly profile: VerifyProfileName;
  readonly env: Readonly<Record<string, string>>;
  readonly reproduce: string;
} {
  const profile = activeProfile(env);
  const depth = Object.fromEntries(
    Object.keys(profile.env).map((name) => [name, env[name] ?? ''])
  );
  const assignments = Object.entries(depth)
    .map(([name, value]) => `${name}=${value}`)
    .join(' ');
  return {
    profile: profile.name,
    env: depth,
    reproduce:
      profile.name === 'nightly'
        ? `${assignments} bun verify-nightly`
        : 'bun verify',
  };
}
