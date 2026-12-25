// @io-wall-ok filesystem
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { githubIssueTracker } from '@libs/exploratory-findings-server-ts/github-issue-tracker';
import { reclassify } from '@libs/exploratory-findings-server-ts/reclassify';
import { REPOSITORY } from '@libs/scenario-catalog-harness-ts/catalog-files';
import { currentCommit } from '@libs/scenario-player-harness-ts/checkout';
import type { FindingKind } from '@pkgs/exploratory-testing-shared-ts/classify';
import { FINDING_KINDS } from '@pkgs/exploratory-testing-shared-ts/classify';
import type { Command } from './command';
import { required } from './command';
import { readFinding } from './tracked-findings';

type DecidedKind = Exclude<FindingKind, 'duplicate'>;

function decidedKind(name: string): DecidedKind {
  const kind = FINDING_KINDS.find((known) => known === name);
  if (kind === undefined || kind === 'duplicate')
    throw new Error(
      `--finding is one of ${FINDING_KINDS.filter((known) => known !== 'duplicate').join(', ')}`
    );
  return kind;
}

export const classifyCommand: Command = async (args, surroundings) => {
  const { values } = parseArgs({
    args,
    options: {
      issue: { type: 'string' },
      finding: { type: 'string' },
      reason: { type: 'string' },
      basis: { type: 'string' },
      intended: { type: 'boolean', default: false },
    },
  });
  const basis = values.basis ?? null;
  if (
    basis !== null &&
    !existsSync(join(REPOSITORY, basis.split(':')[0] ?? ''))
  )
    throw new Error(`--basis names no file here: ${basis}`);
  const access = surroundings.github();
  const finding = await readFinding(
    access,
    Number(required('issue', values.issue))
  );
  const change = reclassify(
    finding,
    {
      finding: decidedKind(required('finding', values.finding)),
      reason: required('reason', values.reason),
      basis,
      intended: values.intended,
    },
    {
      sha: currentCommit(),
      time: new Date(surroundings.clock.now()).toISOString(),
      by: 'exploratory classify',
    }
  );
  const changed = await githubIssueTracker(access).change(
    finding.issue,
    change
  );
  surroundings.print(
    changed === null
      ? `#${String(change.number)} changed meanwhile; run this again`
      : `#${String(change.number)} is ${change.why}`
  );
  return changed === null ? 1 : 0;
};
