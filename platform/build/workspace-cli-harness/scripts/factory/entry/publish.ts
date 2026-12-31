#!/usr/bin/env bun
// @io-wall-ok filesystem process
import { readFileSync } from 'node:fs';
import { publish } from '../app/work';
import { wire, workPorts } from '../composition/wiring';
import { parseOutcome } from '../domain/outcome-codec';
import { Unavailable } from '../domain/unavailable';
import { printLine, processHost } from './host';

function refuse(): never {
  throw new Error('The publishing job never runs the model');
}

if (import.meta.main) {
  const [, , file = ''] = process.argv;
  if (!file) throw new Error('Usage: publish.ts RESULT_FILE');
  const ports = workPorts(
    wire(processHost(true, 45_000)),
    { revision: refuse },
    refuse,
    printLine
  );
  try {
    const outcome = parseOutcome(readFileSync(file, 'utf8'));
    const rejected = await publish(ports, outcome);
    printLine(`Published: ${outcome.kind}`);
    if (rejected !== undefined)
      printLine(`::warning::${rejected}. The work item moved to triage.`);
  } catch (error) {
    if (!(error instanceof Unavailable)) throw error;
    printLine(`::warning::${error.message}. The next run tries again.`);
  }
}
