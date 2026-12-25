#!/usr/bin/env bun
// @io-wall-ok filesystem process
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { isRecord, isString, recordOf } from '../scripts/json-narrow';
import {
  commitsInRange,
  isSpecFile,
  isSpecSideFile,
  ownershipViolations,
} from '../scripts/spec-ownership';
import {
  type Move,
  readTree,
  stageChanges,
  stageMoves,
  type Tree,
} from './assembly-index';
import { assemblyReport } from './assembly-report';
import { execute, TREE_STEPS } from './rehearsal-steps';
import { resolveScratch } from './rehearsal-worktree';
import { git, repositoryRoot } from './repository';

const TRAILER = 'Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>';
const FINAL_SUBJECT =
  'refactor(workspace): rewrite references for the new layout';
const INTERMEDIATE = `This is an intermediate step of a mechanical move. The tree is consistent again at "${FINAL_SUBJECT}".`;

function isSpecMove([from, to]: Move): boolean {
  if (!isSpecFile(from) && !isSpecFile(to)) return false;
  for (const path of [from, to]) {
    if (!isSpecFile(path) && !isSpecSideFile(path))
      throw new Error(
        `The spec gate cannot accept a pure rename from ${from} to ${to}`
      );
  }
  return true;
}

function readMoves(root: string): readonly Move[] {
  const report: unknown = JSON.parse(
    readFileSync(join(root, '.cache/reorg/report.json'), 'utf8')
  );
  if (!isRecord(report) || !recordOf(isString)(report['moves']))
    throw new Error('Invalid reorg move report');
  return Object.entries(report['moves']);
}

function commit(root: string, subject: string, body: string, isSpec = false) {
  if (
    isSpec &&
    !git(root, 'diff', '--cached', '--name-only', '--no-renames', '-z')
      .split('\0')
      .some(isSpecFile)
  )
    throw new Error(
      `Cannot create "${subject}": no spec changes in this phase`
    );
  git(
    root,
    'commit',
    '--quiet',
    '--allow-empty',
    '-m',
    subject,
    '-m',
    body,
    '-m',
    TRAILER
  );
}

function assertTree(root: string, target: string): void {
  git(root, 'diff', '--quiet', '--no-ext-diff', target, 'HEAD', '--');
  const expected = git(root, 'rev-parse', `${target}^{tree}`).trimEnd();
  const actual = git(root, 'rev-parse', 'HEAD^{tree}').trimEnd();
  if (actual !== expected)
    throw new Error(`Expected assembled tree ${expected}, got ${actual}`);
}

function rehearseTree(root: string): string {
  for (const step of TREE_STEPS) {
    if (
      !execute(
        { directory: root, overrides: [], registry: [] },
        step,
        'inherit',
        'assemble'
      )
    )
      throw new Error(`Rehearsal step failed: ${step.name}`);
  }

  git(root, 'add', '--all');
  return git(root, 'write-tree').trimEnd();
}

function commitPreparation(root: string, tip: string, prepared: Tree): void {
  stageChanges(root, tip, prepared, isSpecFile);
  commit(
    root,
    'spec: prepare specs for the bounded-context layout',
    'Collect the spec changes from the prepared tree.',
    true
  );
  stageChanges(root, tip, prepared, (path) => !isSpecFile(path));
  commit(
    root,
    'refactor(workspace): prepare packages for the bounded-context layout',
    'Collect the remaining changes from the prepared tree.'
  );
  assertTree(root, tip);
}

function commitMoves(
  root: string,
  prepared: Tree,
  specMoves: readonly Move[],
  otherMoves: readonly Move[]
): void {
  stageMoves(root, specMoves, prepared);
  commit(
    root,
    'spec: move specs into their contexts',
    `Move the spec paths with their existing Git entries. ${INTERMEDIATE}`,
    true
  );
  stageMoves(root, otherMoves, prepared);
  commit(
    root,
    'refactor(workspace): move packages into product and platform contexts',
    `Move the remaining paths with their existing Git entries. ${INTERMEDIATE}`
  );
}

function commitRewrites(root: string, moved: string, final: Tree): void {
  stageChanges(root, moved, final, isSpecFile);
  commit(
    root,
    'spec: point specs at the new layout',
    `Apply the mover's spec edits and generated spec changes. ${INTERMEDIATE}`,
    true
  );
  stageChanges(root, moved, final, (path) => !isSpecFile(path));
  commit(
    root,
    FINAL_SUBJECT,
    'Apply the remaining rewrites and generated updates from the reorganization.'
  );
  assertTree(root, moved);
}

function assemble(root: string, base: string, tip: string): string {
  const moved = rehearseTree(root);
  const moves = readMoves(root);
  const specMoves: Move[] = [];
  const otherMoves: Move[] = [];
  for (const move of moves) {
    (isSpecMove(move) ? specMoves : otherMoves).push(move);
  }
  const prepared = readTree(root, tip);
  const final = readTree(root, moved);

  git(root, 'reset', '--soft', base);
  git(root, 'read-tree', base);
  commitPreparation(root, tip, prepared);
  commitMoves(root, prepared, specMoves, otherMoves);
  commitRewrites(root, moved, final);

  const commits = commitsInRange(root, `${base}..HEAD`);
  const violations = ownershipViolations(commits);
  if (violations.length > 0)
    throw new Error(
      `Spec ownership verification failed:\n${violations.join('\n')}`
    );
  return assemblyReport({ root, base, commits, specMoves, otherMoves, final });
}

function options() {
  return parseArgs({
    args: process.argv.slice(2),
    options: {
      base: { type: 'string', default: 'origin/main' },
      tip: { type: 'string', default: 'HEAD' },
      branch: { type: 'string' },
      dir: { type: 'string' },
      keep: { type: 'boolean' },
      force: { type: 'boolean' },
      check: { type: 'boolean' },
    },
    strict: true,
  }).values;
}

function validateBranch(root: string, branch: string, force: boolean): void {
  if (git(root, 'check-ref-format', '--branch', branch).trimEnd() !== branch)
    throw new Error(`Expected a literal target branch name, got ${branch}`);
  if (git(root, 'branch', '--show-current').trimEnd() === branch)
    throw new Error(`Cannot assemble onto the current branch: ${branch}`);
  const ref = `refs/heads/${branch}`;
  const existing = git(root, 'for-each-ref', '--format=%(refname)', ref)
    .split('\n')
    .includes(ref);
  if (existing && !force)
    throw new Error(`Branch ${branch} exists. Pass --force to update it.`);
  if (
    git(root, 'worktree', 'list', '--porcelain')
      .split('\n')
      .includes(`branch ${ref}`)
  )
    throw new Error(`Cannot update branch ${branch} while it is checked out`);
}

function main(): void {
  const flags = options();
  if (flags.branch === undefined && !flags.check)
    throw new Error('--branch is required');
  const root = repositoryRoot(process.cwd());
  const { branch } = flags;
  if (branch !== undefined) validateBranch(root, branch, flags.force === true);

  const base = git(
    root,
    'rev-parse',
    '--verify',
    '--end-of-options',
    `${flags.base}^{commit}`
  ).trimEnd();
  const tip = git(
    root,
    'rev-parse',
    '--verify',
    '--end-of-options',
    `${flags.tip}^{commit}`
  ).trimEnd();
  const directory = resolveScratch(
    root,
    flags.dir === undefined
      ? join(dirname(root), 'reorg-assembly')
      : resolve(flags.dir)
  );
  git(root, 'worktree', 'add', '--quiet', '--detach', directory, tip);
  try {
    const report = assemble(directory, base, tip);
    const head = git(directory, 'rev-parse', 'HEAD').trimEnd();
    if (branch !== undefined && !flags.check) {
      git(
        root,
        'branch',
        ...(flags.force ? ['--force'] : []),
        '--',
        branch,
        head
      );
      process.stdout.write(`[assemble] ${branch} -> ${head}\n`);
    } else {
      process.stdout.write(`[assemble] check passed at ${head}\n`);
    }
    process.stdout.write(`${report}\n`);
  } finally {
    if (flags.keep) process.stdout.write(`[assemble] kept ${directory}\n`);
    else git(root, 'worktree', 'remove', '--force', directory);
  }
}

if (import.meta.main) main();
