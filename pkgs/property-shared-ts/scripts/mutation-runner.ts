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

export function detected(
  status: number | null,
  log: string,
  mutant: Pick<Mutant, 'id' | 'evidence'>
): boolean {
  return (
    status === 1 &&
    log.split('\n').includes('Injected ' + mutant.id) &&
    mutant.evidence.test(log) &&
    /^\(fail\) /m.test(log) &&
    /^ +[1-9]\d* fail$/m.test(log) &&
    /error: expect\(|Matcher error:|Counterexample:/.test(log) &&
    !/timed out|Unhandled error|SyntaxError:|Cannot find module/i.test(log)
  );
}

export function baselinePassed(status: number | null, log: string): boolean {
  return (
    status === 0 &&
    /^ +[1-9]\d* pass$/m.test(log) &&
    /^ +0 fail$/m.test(log) &&
    !/^Injected |^ +[1-9]\d* (skip|todo)$/m.test(log)
  );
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
  if (
    mutant === undefined
      ? baselinePassed(result.status, log)
      : detected(result.status, log, mutant)
  )
    return;
  throw new Error(
    (mutant?.id ?? 'baseline') +
      ' failed evidence check for ' +
      testFile +
      ' (' +
      String(result.signal ?? result.status) +
      ')\n' +
      log.slice(-3000)
  );
}

export function runMutations(campaign: Campaign): void {
  const { mutants, entry } = campaign;
  if (
    !mutants.length ||
    new Set(mutants.map((m) => m.id)).size !== mutants.length
  )
    throw new Error('Expected a nonempty set of unique mutation IDs');
  if (!entry.main) {
    const selected = process.env['TEST_MUTANT'];
    if (selected) installMutation(selected, mutants);
    return;
  }
  for (const file of new Set(mutants.map((item) => item.test)))
    bunTest(campaign, file);
  for (const mutant of mutants) {
    bunTest(campaign, mutant.test, mutant);
    process.stdout.write('killed  ' + mutant.id + '\n');
  }
}
