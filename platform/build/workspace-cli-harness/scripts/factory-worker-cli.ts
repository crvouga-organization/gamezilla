#!/usr/bin/env bun
// @io-wall-ok environment process
import { spawnSync } from 'node:child_process';
import { Unavailable } from './factory-availability';
import { commands } from './factory-command';
import { assemble, defaults } from './factory-components';
import { InvalidProposal, sweep } from './factory-core';
import { send, wait } from './factory-host';

const { env } = process;

function required(name: string): string {
  const value = env[name];
  if (!value) throw new Error(`Missing ${name}`);
  return value;
}

function printLine(message: string): void {
  process.stdout.write(`${message}\n`);
}

if (import.meta.main) {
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
    defaults({
      command,
      repository: required('GITHUB_REPOSITORY'),
      inference: {
        protocol: env['INFERENCE_PROTOCOL'],
        endpoint: env['INFERENCE_ENDPOINT'],
        model: env['INFERENCE_MODEL'],
        token: env['INFERENCE_TOKEN'],
      },
      send,
      wait,
      print: printLine,
    })
  );
  try {
    await sweep(factory);
  } catch (error) {
    if (error instanceof Unavailable)
      printLine(
        `::warning::${error.message}. Work stays queued for the next sweep.`
      );
    else if (error instanceof InvalidProposal)
      printLine(`::warning::${error.message}. The issue moved to triage.`);
    else throw error;
  }
}
