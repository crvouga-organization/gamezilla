#!/usr/bin/env bun
// @io-wall-ok environment filesystem process
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { Unavailable } from './factory-availability';
import { commands } from './factory-command';
import { assemble, defaults } from './factory-components';
import { prepare } from './factory-core';
import { send, wait } from './factory-host';
import { sandbox } from './factory-sandbox';
import { diskFiles, workspace } from './factory-workspace';

const { env } = process;

function required(name: string): string {
  const value = env[name];
  if (!value) throw new Error(`Missing ${name}`);
  return value;
}

function printLine(message: string): void {
  process.stdout.write(`${message}\n`);
}

function bench(root: string) {
  const tools = required('FACTORY_TOOLS');
  const mine = (env['PATH'] ?? '')
    .split(':')
    .filter((entry) => entry.startsWith(`${tools}/`));
  const box = sandbox(
    (name, args, timeout) =>
      spawnSync(name, [...args], {
        encoding: 'utf8',
        timeout,
        maxBuffer: 32 * 1024 * 1024,
        env: { PATH: env['PATH'], HOME: env['HOME'] },
      }),
    {
      image: required('FACTORY_IMAGE'),
      root,
      user: `${process.getuid?.() ?? 1000}:${process.getgid?.() ?? 1000}`,
      path: [
        dirname(process.execPath),
        ...mine,
        '/usr/local/bin:/usr/bin:/bin',
      ].join(':'),
      readOnly: [tools],
    }
  );
  const git = (args: string[]) => {
    const done = spawnSync('git', ['-C', root, ...args], {
      encoding: 'utf8',
      timeout: 120_000,
      env: { PATH: env['PATH'], HOME: env['HOME'] },
    });
    if (done.status !== 0) throw new Error(`git ${args[0]} failed`);
    return done.stdout;
  };
  return workspace(diskFiles(root, git), box);
}

if (import.meta.main) {
  const [, , out = ''] = process.argv;
  if (!out) throw new Error('Usage: factory-work-cli.ts RESULT_FILE');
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
          protocol: env['INFERENCE_PROTOCOL'],
          endpoint: env['INFERENCE_ENDPOINT'],
          model: env['INFERENCE_MODEL'],
          token: env['INFERENCE_TOKEN'],
        },
        send,
        wait,
        print: printLine,
      },
      { bench: bench(process.cwd()) }
    )
  );
  try {
    const outcome = await prepare(factory);
    printLine(`Result: ${outcome.kind}`);
    if (outcome.kind === 'triage') printLine(`::warning::${outcome.reason}`);
    writeFileSync(out, JSON.stringify(outcome));
  } catch (error) {
    if (!(error instanceof Unavailable)) throw error;
    printLine(
      `::warning::${error.message}. Work stays queued for the next sweep.`
    );
    writeFileSync(out, JSON.stringify({ kind: 'idle' }));
  }
}
