// @io-wall-ok filesystem process environment

import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export type Mutant = {
  readonly id: string;
  readonly evidence: RegExp;
  readonly file: string;
  readonly find: string;
  readonly replace: string;
  readonly test: string;
};

const REPO = join(import.meta.dirname, '../../..');
type Campaign = {
  readonly entry: ImportMeta;
  readonly mutants: readonly Mutant[];
  readonly flags?: readonly string[];
};

function installMutation(id: string, mutants: readonly Mutant[]): void {
  const mutant = mutants.find((item) => item.id === id);
  if (!mutant) throw new Error('Unknown mutation ' + id);
  const target = join(REPO, mutant.file);
  const source = readFileSync(target, 'utf8');
  if (source.split(mutant.find).length !== 2)
    throw new Error('Expected exactly one mutation site in ' + target);
  Bun.plugin({
    name: id,
    setup(build) {
      build.onLoad(
        { filter: new RegExp(mutant.file.replaceAll('.', '[.]') + '$') },
        ({ path }) => {
          if (path !== target) throw new Error('Unexpected module ' + path);
          process.stderr.write('Injected ' + id + '\n');
          return {
            loader: 'ts',
            contents: source.replace(mutant.find, () => mutant.replace),
          };
        }
      );
    },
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
      env: {
        ...process.env,
        NO_COLOR: '1',
        FORCE_COLOR: '0',
        TEST_MUTANT: mutant?.id ?? '',
        FC_SEED: '424242',
        PBT_NUM_RUNS: '40',
        PBT_RANDOM: '0',
      },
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

export function verifyMutations(campaign: Campaign): ReadonlySet<string> {
  const { mutants } = campaign;
  validateMutants(mutants);
  const killed = new Set<string>();
  for (const file of new Set(mutants.map((item) => item.test)))
    bunTest(campaign, file);
  for (const mutant of mutants) {
    bunTest(campaign, mutant.test, mutant);
    killed.add(mutant.id);
    process.stdout.write('killed  ' + mutant.id + '\n');
  }
  const root = new URL('../../../', import.meta.url).href;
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
