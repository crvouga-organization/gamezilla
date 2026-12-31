// @io-wall-ok environment process
import { inference } from '@platform/factory-adapter-agent-shared/inference-model';
import { worker } from '@platform/factory-adapter-agent-shared/worker';
import { dockerSandbox } from '@platform/factory-adapter-docker-server/docker-sandbox';
import { Unavailable } from '@platform/factory-shared/unavailable';
import { candidate, prepare } from '@platform/factory-shared/work-run';
import { assemble, type HostCapabilities } from './assembly';
import type { FactoryConfig } from './factory-config';
import { gitCommand, gitSource } from './git-source';
import { isolatedHost, printLine } from './process-host';
import { writeText } from './wall-node-fs';
import { workPorts } from './wiring';

const { env } = process;
const IDLE = JSON.stringify({ kind: 'idle' });
const MINUTE = 60_000;
const BUDGET_MINUTES = 25;

function required(name: string): string {
  const value = env[name];
  if (!value) throw new Error(`Missing ${name}`);
  return value;
}

function refuse(): never {
  throw new Error('Looking for work never runs the model');
}

const source = (host: HostCapabilities, config: FactoryConfig) =>
  gitSource(gitCommand(host.spawn), config.searchRoots);

async function peek(config: FactoryConfig, out: string) {
  const host = isolatedHost(45_000);
  const found = await candidate(
    workPorts(assemble(host, config), {
      source: source(host, config),
      worker: refuse,
      started: refuse,
      report: printLine,
      allow: config.allow,
    })
  );
  writeText(out, IDLE);
  printLine(`work=${found !== undefined}`);
}

function budgetMinutes(): number {
  const minutes = Number(env['FACTORY_WORK_MINUTES'] ?? BUDGET_MINUTES);
  if (!Number.isSafeInteger(minutes) || minutes < 1)
    throw new Error('FACTORY_WORK_MINUTES takes whole minutes');
  return minutes;
}

function modelWorker(host: HostCapabilities, config: FactoryConfig) {
  const sandbox = dockerSandbox(
    {
      root: process.cwd(),
      tools: required('FACTORY_TOOLS'),
      path: env['PATH'] ?? '',
      home: env['HOME'],
      runtime: process.execPath,
      user: `${process.getuid?.() ?? 1000}:${process.getgid?.() ?? 1000}`,
    },
    config.sandbox
  );
  const model = inference(
    {
      protocol: env['INFERENCE_PROTOCOL'],
      endpoint: env['INFERENCE_ENDPOINT'],
      model: env['INFERENCE_MODEL'],
      token: env['INFERENCE_TOKEN'],
    },
    (url, init) => host.send(String(url), init)
  );
  return worker({
    source: source(host, config),
    model,
    sandbox,
    rules: { ...config.agent, allow: config.allow },
    wait: host.clock.sleep,
    now: host.clock.now,
    budgetMs: budgetMinutes() * MINUTE,
    report: printLine,
  });
}

async function work(config: FactoryConfig, out: string) {
  const host = isolatedHost(45_000);
  const outcome = await prepare(
    workPorts(assemble(host, config), {
      source: source(host, config),
      worker: modelWorker(host, config),
      started: (outcome) => writeText(out, JSON.stringify(outcome)),
      report: printLine,
      allow: config.allow,
    })
  );
  printLine(`Result: ${outcome.kind}`);
  if (outcome.kind === 'triage') printLine(`::warning::${outcome.reason}`);
  writeText(out, JSON.stringify(outcome));
}

export async function workProgram(
  config: FactoryConfig,
  argv: readonly string[]
): Promise<void> {
  const [mode = '', out = ''] = argv;
  if (!out || !['peek', 'work'].includes(mode))
    throw new Error('Usage: work peek|work RESULT_FILE');
  try {
    await (mode === 'peek' ? peek(config, out) : work(config, out));
  } catch (error) {
    writeText(out, IDLE);
    if (!(error instanceof Unavailable)) throw error;
    printLine(
      `::warning::${error.message}. Work stays queued for the next run.`
    );
    if (mode === 'peek') printLine('work=false');
  }
}
