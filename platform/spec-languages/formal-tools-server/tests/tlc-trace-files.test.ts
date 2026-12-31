import { expect, test } from 'bun:test';
import { existsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  allocateTlcDirectory,
  readSimulationTraces,
} from '@platform/formal-tools-server/wall-node-fs';

test('concurrent model runs cannot read or delete one another’s traces', () => {
  const root = allocateTlcDirectory(tmpdir());
  try {
    const first = allocateTlcDirectory(root.path);
    const second = allocateTlcDirectory(root.path);
    writeFileSync(join(root.path, 'trace_0_1'), 'earlier run');
    writeFileSync(join(first.path, 'trace_0_1'), 'other job');
    writeFileSync(join(second.path, 'trace_0_2'), 'second');
    writeFileSync(join(second.path, 'trace_0_1'), 'first');
    writeFileSync(join(second.path, 'trace_0_1.tmp'), 'partial');
    writeFileSync(join(second.path, 'states'), 'metadata');
    expect(readSimulationTraces(first.path)).toEqual(['other job']);
    first.dispose();
    expect(existsSync(first.path)).toBe(false);
    expect(readSimulationTraces(second.path)).toEqual(['first', 'second']);
    second.dispose();
    expect(readSimulationTraces(root.path)).toEqual(['earlier run']);
  } finally {
    root.dispose();
  }
});
