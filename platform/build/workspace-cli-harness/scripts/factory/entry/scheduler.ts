#!/usr/bin/env bun
import { tick } from '../app/scheduler';
import { wire } from '../composition/wiring';
import { printLine, processHost } from './host';

if (import.meta.main) {
  const lines = await tick(wire(processHost(false, 30_000)));
  printLine(lines.join('\n'));
}
