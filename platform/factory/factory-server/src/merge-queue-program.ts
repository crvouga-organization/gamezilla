// @io-wall-ok process
import { mergeSummary } from '@platform/factory-shared/merge-plan';
import { runMergeQueue } from '@platform/factory-shared/merge-queue-run';
import { Paused } from '@platform/factory-shared/paused';
import { Unavailable } from '@platform/factory-shared/unavailable';
import { assemble } from './assembly';
import type { FactoryConfig } from './factory-config';
import { processHost, warn } from './process-host';

export async function mergeQueueProgram(config: FactoryConfig): Promise<void> {
  try {
    const report = await runMergeQueue(assemble(processHost(), config));
    warn(JSON.stringify(report, null, 2));
    process.stdout.write(mergeSummary(report));
  } catch (error) {
    if (!(error instanceof Unavailable) && !(error instanceof Paused))
      throw error;
    warn(
      `::warning::Merge queue waits for the next run: ${JSON.stringify(error.message)}`
    );
  }
}
