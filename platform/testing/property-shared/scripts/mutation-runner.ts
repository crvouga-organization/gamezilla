// @io-wall-ok filesystem process environment

import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { PINNED_RUNS, PINNED_SEED } from '../src/check-property';

export type Mutant = {
  readonly id: string;
  readonly evidence: RegExp;
  readonly file: string;
  readonly find: string;
  readonly replace: string;
  readonly test: string;
};

const REPO = join(import.meta.dirname, '../../../..');
type Campaign = {
  readonly entry: ImportMeta;
  readonly mutants: readonly Mutant[];
  readonly flags?: readonly string[];
};

export type ScriptedCampaign = Campaign & { readonly poolId: string };

export type SourceEdit = Pick<Mutant, 'id' | 'file' | 'find' | 'replace'>;

type Compiled = { readonly loader: 'js' | 'ts'; readonly contents: string };

const asTypeScript = (contents: string): Compiled => ({
  loader: 'ts',
  contents,
});

export function installSourceEdit(
  { id, file, find, replace }: SourceEdit,
  loaded: () => void,
  compile: (source: string, path: string) => Compiled = asTypeScript
): void {
  const target = join(REPO, file);
  const source = readFileSync(target, 'utf8');
  if (source.split(find).length !== 2)
    throw new Error('Expected exactly one mutation site in ' + target);
  Bun.plugin({
    name: id,
    setup(build) {
      build.onLoad(
        { filter: new RegExp(file.replaceAll('.', '[.]') + '$') },
        ({ path }) => {
          if (path !== target) throw new Error('Unexpected module ' + path);
          loaded();
          return compile(
            source.replace(find, () => replace),
            path
          );
        }
      );
    },
  });
}

function installMutation(id: string, mutants: readonly Mutant[]): void {
  const mutant = mutants.find((item) => item.id === id);
  if (!mutant) throw new Error('Unknown mutation ' + id);
  installSourceEdit(mutant, () => {
    process.stderr.write('Injected ' + id + '\n');
  });
}

function completeRun(log: string): boolean {
  return (
    /^Ran [1-9]\d* tests? across 1 file\./m.test(log) &&
    !/^ +[1-9]\d* (skip|todo|errors?)$/m.test(log) &&
    !/timed out|Unhandled error|SyntaxError:|Cannot find module|error: Could not resolve/i.test(
      log
    )
  );
}

function injectedOnce(log: string, id: string): boolean {
  const injected = log.match(/^Injected .*$/gm);
  return injected?.length === 1 && injected[0] === 'Injected ' + id;
}

export function failedTestRun(status: number | null, output: string): boolean {
  const log = Bun.stripANSI(output);
  return (
    status === 1 &&
    completeRun(log) &&
    /^\(fail\) .+/m.test(log) &&
    /^ +[1-9]\d* fail$/m.test(log)
  );
}

export function detected(
  status: number | null,
  log: string,
  mutant: Pick<Mutant, 'id' | 'evidence'>
): boolean {
  return (
    failedTestRun(status, log) &&
    injectedOnce(log, mutant.id) &&
    mutant.evidence.test(log) &&
    /error: expect\(|Matcher error:|Counterexample:/.test(log)
  );
}

function cleanRun(status: number | null, log: string): boolean {
  return (
    status === 0 &&
    completeRun(log) &&
    /^ +[1-9]\d* pass$/m.test(log) &&
    /^ +0 fail$/m.test(log)
  );
}

export function baselinePassed(status: number | null, log: string): boolean {
  return cleanRun(status, log) && !/^Injected /m.test(log);
}

type BatchJob = {
  readonly testFile: string;
  readonly mutantId: string;
  readonly pattern?: string;
};

type BatchRequest = {
  readonly cwd: string;
  readonly preload: string;
  readonly flags: readonly string[];
  readonly jobs: readonly BatchJob[];
};

type BatchOutcome = {
  readonly status: number | null;
  readonly signal: string | null;
  readonly stderr: string;
};

function childEnv(mutantId: string): NodeJS.ProcessEnv {
  return {
    ...process.env,
    NO_COLOR: '1',
    FORCE_COLOR: '0',
    TEST_MUTANT: mutantId,
    FC_SEED: String(PINNED_SEED),
    PBT_NUM_RUNS: String(PINNED_RUNS),
    PBT_RANDOM: '0',
  };
}

function bunTest(campaign: Campaign, testFile: string, mutant?: Mutant): void {
  const result = spawnSync(
    process.execPath,
    [
      'test',
      '--preload',
      campaign.entry.path,
      ...(campaign.flags ?? []),
      testFile,
    ],
    {
      cwd: join(campaign.entry.dirname, '..'),
      timeout: 600_000,
      encoding: 'utf8',
      env: childEnv(mutant?.id ?? ''),
    }
  );
  const log = result.stderr ?? '';
  if (result.error) throw result.error;
  if (result.signal)
    throw new Error(
      testFile + ' terminated with ' + result.signal + '\n' + log.slice(-3000)
    );
  verifyEvidence(result.status, log, testFile, mutant);
}

async function runSingleAsync(
  request: BatchRequest,
  job: BatchJob
): Promise<BatchOutcome> {
  const proc = Bun.spawn(
    [
      process.execPath,
      'test',
      '--preload',
      request.preload,
      ...request.flags,
      ...(job.pattern ? ['--test-name-pattern', job.pattern] : []),
      job.testFile,
    ],
    {
      cwd: request.cwd,
      stdout: 'ignore',
      stderr: 'pipe',
      env: childEnv(job.mutantId),
    }
  );
  const [status, stderr] = await Promise.all([
    proc.exited,
    new Response(proc.stderr).text(),
  ]);
  return {
    status,
    signal: proc.signalCode == null ? null : String(proc.signalCode),
    stderr,
  };
}

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stringList(value: unknown): readonly string[] {
  if (!Array.isArray(value) || !value.every((v) => typeof v === 'string'))
    throw new Error('Invalid string array');
  return value;
}

function parseBatchJob(value: unknown): BatchJob {
  if (
    !isObjectRecord(value) ||
    typeof value['testFile'] !== 'string' ||
    typeof value['mutantId'] !== 'string' ||
    (value['pattern'] !== undefined && typeof value['pattern'] !== 'string')
  )
    throw new Error('Invalid mutation batch job');
  return {
    testFile: value['testFile'],
    mutantId: value['mutantId'],
    ...(value['pattern'] === undefined ? {} : { pattern: value['pattern'] }),
  };
}

function parseBatchRequest(raw: string): BatchRequest {
  const parsed: unknown = JSON.parse(raw);
  if (
    !isObjectRecord(parsed) ||
    typeof parsed['cwd'] !== 'string' ||
    typeof parsed['preload'] !== 'string' ||
    !Array.isArray(parsed['jobs'])
  )
    throw new Error('Invalid mutation batch request');
  return {
    cwd: parsed['cwd'],
    preload: parsed['preload'],
    flags: stringList(parsed['flags']),
    jobs: parsed['jobs'].map(parseBatchJob),
  };
}

function parseBatchOutcome(value: unknown): BatchOutcome {
  if (
    !isObjectRecord(value) ||
    (value['status'] !== null && typeof value['status'] !== 'number') ||
    (value['signal'] !== null && typeof value['signal'] !== 'string') ||
    typeof value['stderr'] !== 'string'
  )
    throw new Error('Invalid mutation batch outcome');
  return {
    status: value['status'],
    signal: value['signal'],
    stderr: value['stderr'],
  };
}

function parseBatchOutcomes(raw: string): readonly BatchOutcome[] {
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed)) throw new Error('Invalid mutation batch result');
  return parsed.map(parseBatchOutcome);
}

async function runBatchWorker(): Promise<void> {
  const raw = process.env['MUTATION_BATCH_REQUEST'];
  if (!raw) throw new Error('Missing MUTATION_BATCH_REQUEST');
  const request = parseBatchRequest(raw);
  const maxWidth =
    process.env['CRITICAL_OUTPUT'] ||
    process.env['VERIFY_TEST_CONCURRENCY'] === '1'
      ? 2
      : 4;
  const width = Math.max(
    1,
    Math.min(request.jobs.length, maxWidth, availableParallelism())
  );
  const outcomes: BatchOutcome[] = Array.from({ length: request.jobs.length });
  let next = 0;
  const worker = async (): Promise<void> => {
    for (let step = 0; step < request.jobs.length; step++) {
      const index = next;
      if (index >= request.jobs.length) return;
      next = index + 1;
      const job = request.jobs[index];
      if (!job) return;
      outcomes[index] = await runSingleAsync(request, job);
    }
  };
  await Promise.all(Array.from({ length: width }, () => worker()));
  process.stdout.write(JSON.stringify(outcomes));
}

function runBatchSync(
  campaign: Campaign,
  jobs: readonly BatchJob[]
): readonly BatchOutcome[] {
  const request: BatchRequest = {
    cwd: join(campaign.entry.dirname, '..'),
    preload: campaign.entry.path,
    flags: campaign.flags ?? [],
    jobs,
  };
  const result = spawnSync(
    process.execPath,
    [import.meta.filename, '--batch'],
    {
      cwd: REPO,
      timeout: 600_000,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      env: { ...process.env, MUTATION_BATCH_REQUEST: JSON.stringify(request) },
    }
  );
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw new Error(
      'Mutation batch runner failed (' +
        String(result.status) +
        ')\n' +
        (result.stderr ?? '').slice(-3000)
    );
  return parseBatchOutcomes(result.stdout);
}

function checkOutcome(
  outcome: BatchOutcome,
  testFile: string,
  mutant?: Mutant
): void {
  if (outcome.signal)
    throw new Error(
      testFile +
        ' terminated with ' +
        outcome.signal +
        '\n' +
        outcome.stderr.slice(-3000)
    );
  verifyEvidence(outcome.status, outcome.stderr, testFile, mutant);
}

function verifyEvidence(
  status: number | null,
  log: string,
  testFile: string,
  mutant?: Mutant
): void {
  if (mutant && cleanRun(status, log) && injectedOnce(log, mutant.id))
    throw new Error('Surviving mutation ' + mutant.id + ' in ' + testFile);
  if (
    mutant === undefined
      ? baselinePassed(status, log)
      : detected(status, log, mutant)
  )
    return;
  throw new Error(
    (mutant?.id ?? 'baseline') +
      ' failed evidence check for ' +
      testFile +
      ' (' +
      String(status) +
      ')\n' +
      log.slice(-3000)
  );
}

function validateMutants(mutants: readonly Mutant[]): void {
  if (
    !mutants.length ||
    mutants.some((m) => !m.id.trim()) ||
    new Set(mutants.map((m) => m.id)).size !== mutants.length
  )
    throw new Error('Expected a nonempty set of unique mutation IDs');
  const edits = new Set<string>();
  for (const { file, find, replace } of mutants) {
    const edit = JSON.stringify([file, find, replace]);
    if (!find || find === replace || edits.has(edit))
      throw new Error('Expected distinct source changes in ' + file);
    edits.add(edit);
  }
}

const REGEX_META = new Set([...'\\()[]{}|^$*+?']);

function hasNamePattern(flags: readonly string[]): boolean {
  return flags.some(
    (flag) =>
      flag === '--test-name-pattern' ||
      flag === '-t' ||
      flag.startsWith('--test-name-pattern=')
  );
}

function evidencePattern(
  evidence: RegExp,
  flags: readonly string[]
): string | undefined {
  if (hasNamePattern(flags)) return undefined;
  const prefix = '\\(fail\\)';
  if (!evidence.source.startsWith(prefix)) return undefined;
  let rest = evidence.source.slice(prefix.length).trimStart();
  if (rest.startsWith('.*')) {
    rest = rest.slice(2).trimStart();
    if (rest.startsWith('>')) rest = rest.slice(1).trimStart();
  }
  const text = rest.trim();
  if (text.length < 4 || [...text].some((ch) => REGEX_META.has(ch)))
    return undefined;
  return text;
}

function verifyBatchResults(
  campaign: Campaign,
  baselines: readonly string[],
  mutants: readonly Mutant[],
  killed: Set<string>
): void {
  const flags = campaign.flags ?? [];
  const jobs: BatchJob[] = [
    ...baselines.map((testFile) => ({ testFile, mutantId: '' })),
    ...mutants.map((mutant) => {
      const pattern = evidencePattern(mutant.evidence, flags);
      return {
        testFile: mutant.test,
        mutantId: mutant.id,
        ...(pattern === undefined ? {} : { pattern }),
      };
    }),
  ];
  const outcomes = runBatchSync(campaign, jobs);
  for (const [i, file] of baselines.entries()) {
    const outcome = outcomes[i];
    if (!outcome) throw new Error('Missing baseline outcome');
    checkOutcome(outcome, file);
  }
  for (const [i, mutant] of mutants.entries()) {
    const job = jobs[baselines.length + i];
    const outcome = outcomes[baselines.length + i];
    if (!outcome) throw new Error('Missing mutant outcome');
    if (
      job?.pattern !== undefined &&
      (outcome.signal !== null ||
        !detected(outcome.status, outcome.stderr, mutant))
    )
      bunTest(campaign, mutant.test, mutant);
    else checkOutcome(outcome, mutant.test, mutant);
    killed.add(mutant.id);
    process.stdout.write('killed  ' + mutant.id + '\n');
  }
}

function verifySerialResults(
  campaign: Campaign,
  baselines: readonly string[],
  mutants: readonly Mutant[],
  killed: Set<string>
): void {
  for (const file of baselines) bunTest(campaign, file);
  for (const mutant of mutants) {
    bunTest(campaign, mutant.test, mutant);
    killed.add(mutant.id);
    process.stdout.write('killed  ' + mutant.id + '\n');
  }
}

export function verifyMutations(campaign: Campaign): ReadonlySet<string> {
  const { mutants } = campaign;
  validateMutants(mutants);
  const killed = new Set<string>();
  const baselines = [...new Set(mutants.map((item) => item.test))];
  if (baselines.length + mutants.length <= 2)
    verifySerialResults(campaign, baselines, mutants, killed);
  else verifyBatchResults(campaign, baselines, mutants, killed);
  const root = new URL('../../../../', import.meta.url).href;
  if (!campaign.entry.url.startsWith(root))
    throw new Error('Unexpected campaign outside repository');
  const origin = campaign.entry.url.slice(root.length);
  process.stdout.write(
    'MUTATION_EVIDENCE ' +
      JSON.stringify({ origin, total: mutants.length, killed: [...killed] }) +
      '\n'
  );
  return killed;
}

export function runMutations(campaign: Campaign): void {
  if (campaign.entry.main) {
    verifyMutations(campaign);
    return;
  }
  const selected = process.env['TEST_MUTANT'];
  if (selected) installMutation(selected, campaign.mutants);
}

if (import.meta.main && process.argv[2] === '--batch') {
  await runBatchWorker();
}
