import { Unavailable } from '@platform/factory-shared/unavailable';
import { publish } from '@platform/factory-shared/work-run';
import { assemble } from './assembly';
import type { FactoryConfig } from './factory-config';
import { parseOutcome } from './outcome-codec';
import { isolatedHost, printLine } from './process-host';
import { readText } from './wall-node-fs';
import { workPorts } from './wiring';

function refuse(): never {
  throw new Error('The publishing job never runs the model');
}

export async function publishProgram(
  config: FactoryConfig,
  file: string | undefined
): Promise<void> {
  if (!file) throw new Error('Usage: publish RESULT_FILE');
  const ports = workPorts(assemble(isolatedHost(45_000), config), {
    source: { revision: refuse },
    worker: refuse,
    started: refuse,
    report: printLine,
    allow: config.allow,
  });
  try {
    const outcome = parseOutcome(readText(file));
    const rejected = await publish(ports, outcome);
    printLine(`Published: ${outcome.kind}`);
    if (rejected !== undefined)
      printLine(`::warning::${rejected}. The work item moved to triage.`);
  } catch (error) {
    if (!(error instanceof Unavailable)) throw error;
    printLine(`::warning::${error.message}. The next run tries again.`);
  }
}
