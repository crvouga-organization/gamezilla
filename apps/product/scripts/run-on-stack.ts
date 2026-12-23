#!/usr/bin/env bun

// @io-wall-ok process environment

import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { bootLocalhostStack } from './boot-stack';
import { removeManifest } from './manifest';
import { specProcessExit } from './spec-process';
import { parseStackOptions } from './stack-options';

const REPO_ROOT = join(import.meta.dir, '../../..');

async function runOnStack(command: readonly string[]): Promise<number> {
  const [program, ...args] = command;
  if (program === undefined)
    throw new Error('name the command to run on the stack');
  const options = parseStackOptions([
    '--no-local-seed',
    '--synthetic-population-workers=0',
    '--frozen-web',
    '--test-hooks',
  ]);
  const stack = await bootLocalhostStack(options, false, 'isolated');
  try {
    return await specProcessExit(
      spawn(program, args, {
        cwd: REPO_ROOT,
        stdio: 'inherit',
        env: {
          ...process.env,
          HARNESS_MODE: 'stack',
          HARNESS_WITH_DOM: '0',
          LOCALHOST_STACK_MANIFEST: stack.manifestPath,
        },
      })
    );
  } finally {
    await stack.stop();
    removeManifest(REPO_ROOT, options.instanceId);
  }
}

process.exit(await runOnStack(process.argv.slice(2)));
