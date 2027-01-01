import type { Model, Sandbox } from '@platform/factory-shared/agent-ports';
import { restrictedEdit } from '@platform/factory-shared/edit-policy';
import type {
  QueueWorker,
  Report,
  Source,
} from '@platform/factory-shared/host-ports';
import { retry } from '@platform/factory-shared/retry';
import { propose } from './agent';
import type { Rules } from './agent-config';
import { InferenceBusy } from './inference-model';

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
    const remainingMs = () => Math.max(0, deadline - parts.now());
    return propose(
      item,
      {
        restricted: restrictedEdit,
        files: await parts.source.files(),
        read: parts.source.read,
        search: parts.source.search,
        note: parts.report,
        run: parts.sandbox.run,
        tidy: parts.sandbox.tidy,
        notes,
        remainingMs,
        expired: () => remainingMs() === 0,
      },
      (messages) =>
        retry(
          async () => {
            if (!remainingMs())
              throw new InferenceBusy('Inference retry deadline reached');
            return parts.model(messages);
          },
          async (delay) => {
            if (delay >= remainingMs())
              throw new InferenceBusy('Inference retry deadline reached');
            await parts.wait(delay);
          }
        ),
      parts.rules
    );
  };
}
