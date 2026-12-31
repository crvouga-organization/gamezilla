import { tick } from '@platform/factory-shared/scheduler';
import { assemble } from './assembly';
import type { FactoryConfig } from './factory-config';
import { printLine, processHost } from './process-host';

export async function schedulerProgram(config: FactoryConfig): Promise<void> {
  const lines = await tick(assemble(processHost(30_000), config));
  printLine(lines.join('\n'));
}
