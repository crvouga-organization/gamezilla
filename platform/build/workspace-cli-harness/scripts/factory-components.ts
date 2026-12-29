import { allowed, inReach, propose, validate } from './factory-agent';
import { retryChat } from './factory-availability';
import type { Command } from './factory-command';
import type { Factory, Source } from './factory-core';
import { gitSource } from './factory-git-source';
import { checkpoint, github } from './factory-github';
import {
  type Inference,
  type InferenceSettings,
  inference,
  type Transport,
} from './factory-inference';

export type Host = {
  readonly command: Command;
  readonly repository: string;
  readonly inference: InferenceSettings;
  readonly send: Transport;
  readonly wait: (delay: number) => Promise<void>;
  readonly print: (message: string) => void;
};

export type Components = Omit<Factory, 'work'> & {
  source: Source;
  infer: Inference;
  retry: (request: () => Promise<string>) => Promise<string>;
  agent: typeof propose;
  allow: (path: string) => boolean;
};

export function assemble(parts: Components): Factory {
  return {
    ...parts,
    work: async (task) =>
      parts.agent(
        task,
        {
          files: await parts.source.files(),
          read: (path) => parts.source.read(path),
          search: (text) => parts.source.search(text),
          note: parts.report,
        },
        (messages) => parts.retry(() => parts.infer(messages)),
        parts.allow
      ),
  };
}

export function defaults(
  host: Host,
  overrides: Partial<Components> = {}
): Components {
  const allow = overrides.allow ?? allowed;
  const hub = github(host.command, host.repository);
  const paused = overrides.paused ?? hub.paused;
  const git = gitSource(host.command);
  return {
    queue: hub.queue,
    paused,
    current: hub.current,
    revision: git.revision,
    source: git.source,
    infer: (messages) => inference(host.inference, host.send)(messages),
    retry: (request) => retryChat(request, host.wait),
    agent: propose,
    allow,
    validate: (changes) => validate(changes, allow),
    storage: hub.storage(allow, async () => paused()),
    reviews: hub.reviews,
    key: checkpoint,
    select: (tasks) => tasks.find((item) => inReach(item, allow)),
    report: host.print,
    ...overrides,
  };
}
