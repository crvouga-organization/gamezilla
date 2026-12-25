#!/usr/bin/env bun
// @io-wall-ok clock filesystem process
import { closeSync, mkdirSync, openSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  execute,
  GATE_STEPS,
  type Run,
  type Step,
  TREE_STEPS,
} from './rehearsal-steps';
import {
  openRehearsal,
  removeRehearsal,
  resetRehearsal,
  resolveScratch,
} from './rehearsal-worktree';
import { repositoryRoot } from './repository';

const STEPS = [...TREE_STEPS, ...GATE_STEPS];

interface LoggedRun extends Run {
  readonly logs: string;
}

interface Outcome {
  readonly step: string;
  readonly result: 'PASS' | 'FAIL' | 'NOT RUN';
  readonly seconds: number;
  readonly log: string;
}

function logFile(run: LoggedRun, step: Step): string {
  return join(run.logs, `${step.name}.log`);
}

function runStep(run: LoggedRun, step: Step): Outcome {
  const log = logFile(run, step);
  const started = performance.now();
  const output = openSync(log, 'w');
  const result = execute(run, step, output, 'rehearse') ? 'PASS' : 'FAIL';
  closeSync(output);
  const seconds = Math.round((performance.now() - started) / 1000);
  process.stdout.write(`[rehearse] ${result} ${step.name}\n`);
  return { step: step.name, result, seconds, log };
}

function runSteps(run: LoggedRun, steps: readonly Step[]): readonly Outcome[] {
  for (const step of steps) rmSync(logFile(run, step), { force: true });
  const outcomes: Outcome[] = [];
  let stopped = false;
  for (const step of steps) {
    const outcome: Outcome = stopped
      ? { step: step.name, result: 'NOT RUN', seconds: 0, log: '-' }
      : runStep(run, step);
    outcomes.push(outcome);
    stopped ||= step.stopsRun === true && outcome.result === 'FAIL';
  }
  return outcomes;
}

function formatTable(outcomes: readonly Outcome[]): string {
  const rows = [
    ['step', 'result', 'seconds', 'log'],
    ['---', '---', '---', '---'],
    ...outcomes.map(({ step, result, seconds, log }) => [
      step,
      result,
      String(seconds),
      log,
    ]),
  ];
  return rows.map((row) => `| ${row.join(' | ')} |\n`).join('');
}

function options() {
  return parseArgs({
    args: process.argv.slice(2),
    options: {
      dir: { type: 'string' },
      keep: { type: 'boolean' },
      only: { type: 'string' },
      registry: { type: 'string' },
      'text-edits': { type: 'string' },
    },
    strict: true,
  }).values;
}

function main(): void {
  const flags = options();
  const root = repositoryRoot(process.cwd());
  const steps = STEPS.filter(
    ({ name }) => flags.only === undefined || name === flags.only
  );
  if (steps.length === 0)
    throw new Error(
      `Unknown step ${flags.only ?? ''}; choose ${STEPS.map(({ name }) => name).join(', ')}`
    );
  const directory = resolveScratch(
    root,
    flags.dir ? resolve(flags.dir) : join(dirname(root), 'reorg-rehearsal')
  );
  const registry = flags.registry
    ? ['--registry', resolve(flags.registry)]
    : [];
  const textEdits = flags['text-edits']
    ? ['--text-edits', resolve(flags['text-edits'])]
    : [];
  const run: LoggedRun = {
    directory,
    logs: `${directory}-logs`,
    registry,
    overrides: [...registry, ...textEdits],
  };
  if (flags.only === undefined) resetRehearsal(root, directory);
  else openRehearsal(directory);
  mkdirSync(run.logs, { recursive: true });
  const outcomes = runSteps(run, steps);
  if (flags.only === undefined && !flags.keep) removeRehearsal(root, directory);
  else process.stdout.write(`[rehearse] kept ${directory}\n`);
  process.stdout.write(formatTable(outcomes));
  if (outcomes.some(({ result }) => result !== 'PASS')) process.exitCode = 1;
}

main();
