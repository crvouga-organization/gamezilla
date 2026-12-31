#!/usr/bin/env bun
// @io-wall-ok environment filesystem process
import { writeFileSync } from 'node:fs';
import { worker } from '../adapters/agent/worker';
import { dockerSandbox } from '../adapters/docker/docker-sandbox';
import { gitCommand, gitSource } from '../adapters/git/source';
import { inference } from '../adapters/inference/model';
import { candidate, prepare } from '../app/work';
import { wire, workPorts } from '../composition/wiring';
import { allowed } from '../domain/edit-policy';
import { Unavailable } from '../domain/unavailable';
import { printLine, processHost } from './host';

const { env } = process;

function required(name: string): string {
  const value = env[name];
  if (!value) throw new Error(`Missing ${name}`);
  return value;
}

function refuse(): never {
  throw new Error('Looking for work never runs the model');
}

const source = (host: ReturnType<typeof processHost>) =>
  gitSource(gitCommand(host.spawn));

async function peek(out: string) {
  const host = processHost(true, 45_000);
  const found = await candidate(
    workPorts(wire(host), source(host), refuse, printLine)
  );
  writeFileSync(out, JSON.stringify({ kind: 'idle' }));
  printLine(`work=${found !== undefined}`);
}

async function work(out: string) {
  const host = processHost(true, 45_000);
  const code = source(host);
  const sandbox = dockerSandbox({
    root: process.cwd(),
    tools: required('FACTORY_TOOLS'),
    path: env['PATH'] ?? '',
    home: env['HOME'],
    runtime: process.execPath,
    user: `${process.getuid?.() ?? 1000}:${process.getgid?.() ?? 1000}`,
  });
  const model = inference(
    {
      protocol: env['INFERENCE_PROTOCOL'],
      endpoint: env['INFERENCE_ENDPOINT'],
      model: env['INFERENCE_MODEL'],
      token: env['INFERENCE_TOKEN'],
    },
    (url, init) => host.send(String(url), init)
  );
  const outcome = await prepare(
    workPorts(
      wire(host),
      code,
      worker({
        source: code,
        model,
        sandbox,
        allow: allowed,
        wait: host.clock.sleep,
        report: printLine,
      }),
      printLine
    )
  );
  printLine(`Result: ${outcome.kind}`);
  if (outcome.kind === 'triage') printLine(`::warning::${outcome.reason}`);
  writeFileSync(out, JSON.stringify(outcome));
}

if (import.meta.main) {
  const [, , mode = '', out = ''] = process.argv;
  if (!out || !['peek', 'work'].includes(mode))
    throw new Error('Usage: work.ts peek|work RESULT_FILE');
  try {
    await (mode === 'peek' ? peek(out) : work(out));
  } catch (error) {
    if (!(error instanceof Unavailable)) throw error;
    printLine(
      `::warning::${error.message}. Work stays queued for the next run.`
    );
    if (mode === 'peek') printLine('work=false');
  }
}
