import { expect, test } from 'bun:test';
import { observeSolidDiagnostics } from '@platform/bun-test-solid-client/diagnostics';
import { OBSERVE } from 'solid-js';

test.each([
  'STRICT_READ_UNTRACKED',
  'NO_OWNER_CLEANUP',
  'UNCOMMITTED_INPUT_OVERWRITTEN',
  'INVARIANT_VIOLATION',
] as const)(
  'a %s finding fails its own scenario and leaves the next one clean',
  (code) => {
    if (!OBSERVE) throw new Error('missing development diagnostics');
    const finish = observeSolidDiagnostics();
    OBSERVE.diagnostics.emit({
      code,
      kind: 'error',
      severity: code === 'INVARIANT_VIOLATION' ? 'error' : 'warn',
      message: 'regression',
      ownerPath: ['Test', 'Field'],
    });
    expect(finish).toThrow(`${code} in Test > Field`);
    const next = observeSolidDiagnostics();
    OBSERVE.diagnostics.emit({
      code,
      kind: 'perf',
      severity: 'info',
      message: 'trace only',
    });
    expect(next).not.toThrow();
  }
);
