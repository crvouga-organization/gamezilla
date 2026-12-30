#!/usr/bin/env bun
// @io-wall-ok environment filesystem process
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { Unavailable } from './factory-availability';
import { commands } from './factory-command';
import { assemble, defaults } from './factory-components';
import { publish } from './factory-core';
import { parseOutcome } from './factory-outcome';

const { env } = process;

function required(name: string): string {
  const value = env[name];
  if (!value) throw new Error(`Missing ${name}`);
  return value;
}
function refuse(): never {
  throw new Error('The publishing job never runs the model');
}
function printLine(message: string): void {
  process.stdout.write(`${message}\n`);
}

if (import.meta.main) {
  const [, , file = ''] = process.argv;
  if (!file) throw new Error('Usage: factory-publish-cli.ts RESULT_FILE');
  const token = required('GH_TOKEN');
  const command = commands((name, args, input) =>
    spawnSync(name, [...args], {
      encoding: 'utf8',
      input,
      timeout: 45_000,
      maxBuffer: 32 * 1024 * 1024,
      env: {
        PATH: env['PATH'],
        HOME: env['HOME'],
        ...(name === 'gh' ? { GH_TOKEN: token } : {}),
      },
    })
  );
  const factory = assemble(
    defaults(
      {
        command,
        repository: required('GITHUB_REPOSITORY'),
        inference: {
          protocol: undefined,
          endpoint: undefined,
          model: undefined,
          token: undefined,
        },
        send: refuse,
        wait: refuse,
        print: printLine,
      },
      { agent: refuse }
    )
  );
  try {
    const outcome = parseOutcome(readFileSync(file, 'utf8'));
    const rejected = await publish(factory, outcome);
    printLine(`Published: ${outcome.kind}`);
    if (rejected !== undefined)
      printLine(`::warning::${rejected}. The issue moved to triage.`);
  } catch (error) {
    if (!(error instanceof Unavailable)) throw error;
    printLine(`::warning::${error.message}. The next sweep tries again.`);
  }
}
