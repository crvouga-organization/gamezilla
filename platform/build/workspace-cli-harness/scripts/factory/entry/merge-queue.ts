#!/usr/bin/env bun
// @io-wall-ok process
import { runMergeQueue } from '../app/merge-queue';
import { wire } from '../composition/wiring';
import { mergeSummary } from '../domain/merge-queue';
import { Paused } from '../domain/paused';
import { Unavailable } from '../domain/unavailable';
import { processHost, warn } from './host';

if (import.meta.main) {
  try {
    const report = await runMergeQueue(wire(processHost(false)));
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
