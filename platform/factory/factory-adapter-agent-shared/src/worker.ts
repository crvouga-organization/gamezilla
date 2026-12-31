import type { Model, Sandbox } from '@platform/factory-shared/agent-ports';
import type { Report } from '@platform/factory-shared/host-ports';
import { retry } from '@platform/factory-shared/retry';
import type { QueueWorker, Source } from '@platform/factory-shared/work-ports';
import { propose } from './agent';
import type { Rules } from './agent-config';

export type WorkerParts = {
  readonly source: Source;
  readonly model: Model;
  readonly sandbox: Sandbox;
  readonly rules: Rules;
  readonly wait: (delay: number) => Promise<void>;
  readonly now: () => number;
  readonly budgetMs: number;
  readonly report: Report;
};

export function worker(parts: WorkerParts): QueueWorker {
  return async (item, notes) => {
    const deadline = parts.now() + parts.budgetMs;
    return propose(
      item,
      {
        files: await parts.source.files(),
        read: parts.source.read,
        search: parts.source.search,
        note: parts.report,
        run: parts.sandbox.run,
        check: parts.sandbox.check,
        tidy: parts.sandbox.tidy,
        notes,
        expired: () => parts.now() > deadline,
      },
      (messages) => retry(() => parts.model(messages), parts.wait),
      parts.rules
    );
  };
}
