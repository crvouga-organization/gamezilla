import type { Allow } from '../../domain/edit-policy';
import { retry } from '../../domain/retry';
import type { Model, Sandbox } from '../../ports/agent';
import type { Report } from '../../ports/host';
import type { Source, Worker } from '../../ports/work';
import { propose } from './agent';

export type WorkerParts = {
  readonly source: Source;
  readonly model: Model;
  readonly sandbox: Sandbox;
  readonly allow: Allow;
  readonly wait: (delay: number) => Promise<void>;
  readonly report: Report;
};

export function worker(parts: WorkerParts): Worker {
  return async (item) =>
    propose(
      item,
      {
        files: await parts.source.files(),
        read: parts.source.read,
        search: parts.source.search,
        note: parts.report,
        run: parts.sandbox.run,
        check: parts.sandbox.check,
        tidy: parts.sandbox.tidy,
      },
      (messages) => retry(() => parts.model(messages), parts.wait),
      parts.allow
    );
}
