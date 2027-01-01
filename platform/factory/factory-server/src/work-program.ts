// @io-wall-ok environment process
import {
  InferenceBusy,
  inference,
} from '@platform/factory-adapter-agent-shared/inference-model';
import { worker } from '@platform/factory-adapter-agent-shared/worker';
import { dockerSandbox } from '@platform/factory-adapter-docker-server/docker-sandbox';
import { inReach } from '@platform/factory-shared/edit-policy';
import { InvalidProposal } from '@platform/factory-shared/invalid-proposal';
import { plain } from '@platform/factory-shared/text';
import { spawner } from './commands';
import { evidence } from './evidence';
import type { FactoryConfig } from './factory-config';
import { gitCommand, gitSource } from './git-source';
import {
  type Api,
  context,
  eligible,
  getIssue,
  github,
  history,
  labelled,
} from './github';
import { send } from './http-send';
import { current, RepairReleased, whileClaimed } from './lease';
import { systemClock } from './system-clock';

const { env } = process;
function modelWorker(config: FactoryConfig, api: Api, id: number) {
  const sandbox = dockerSandbox(
    {
      root: process.cwd(),
      tools: env['FACTORY_TOOLS'] ?? '',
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
    send
  );
  const spawn = spawner(
    () => ({ PATH: env['PATH'], HOME: env['HOME'] }),
    45_000
  );
  return worker({
    source: gitSource(gitCommand(spawn), config.searchRoots),
    model: whileClaimed(model, api, id, systemClock.now),
    sandbox,
    rules: { ...config.agent, allow: config.allow },
    wait: systemClock.sleep,
    now: systemClock.now,
    budgetMs: 25 * 60_000,
    report: (line) => process.stdout.write(`${line}\n`),
  });
}

export async function workProgram(config: FactoryConfig) {
  if (!env['FACTORY_TOOLS']) throw new Error('Missing tool path');
  const { id, run } = context();
  const api = github();
  const issue = await getIssue(api, id);
  const notes = await history(api, id);
  if (
    !eligible(issue) ||
    !labelled(issue, 'claimed') ||
    !current(notes, run, systemClock.now())
  ) {
    return { skip: true };
  }
  const previous = notes
    .filter((c) => /^<!-- agent-(failed|fix):/.test(c.body))
    .slice(-3)
    .map((c) => c.body);
  const diagnostic = await evidence(api, issue).catch(() => {
    process.stdout.write(
      'Annotations unavailable, using the issue and the local checkout.\n'
    );
    return '';
  });
  const item = {
    id: String(id),
    title: issue.title,
    body: [diagnostic, issue.body].filter(Boolean).join('\n'),
  };
  if (!inReach(item, config.allow))
    return {
      reason: 'The named path requires an authorized maintainer.',
      restricted: true,
    };
  try {
    const changes = await modelWorker(config, api, id)(item, previous);
    return { changes };
  } catch (error) {
    if (error instanceof RepairReleased) return { skip: true };
    if (error instanceof InferenceBusy) {
      process.stdout.write(
        '::warning::Inference capacity exhausted. Releasing the issue for retry.\n'
      );
      return { skip: true, busy: true };
    }
    if (!(error instanceof InvalidProposal)) throw error;
    return { reason: plain(error.message, 600) };
  }
}
