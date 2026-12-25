import type { Timers } from '@platform/clock-shared/types';
import type { Diagnostic, DiagnosticProvider } from './types';

const MAX_DIAGNOSTIC_BYTES = 64_000;
const UNKNOWN_DIAGNOSTIC_NAME = 'unknown diagnostic';

function providerName(provider: DiagnosticProvider): string {
  try {
    return provider.name.slice(0, 80);
  } catch {
    return UNKNOWN_DIAGNOSTIC_NAME;
  }
}

type Collected =
  | Extract<Diagnostic, { status: 'unavailable' }>
  | {
      readonly name: string;
      readonly status: 'available';
      readonly json: string;
      readonly bytes: number;
    };

const encoder = new TextEncoder();

function stringify(value: unknown): string | undefined {
  return JSON.stringify(value);
}

function encode(name: string, value: unknown): Collected {
  const json = stringify(value);
  if (json === undefined) throw new Error('No diagnostic value');
  if (json.length > MAX_DIAGNOSTIC_BYTES)
    throw new Error('Diagnostic too large');
  const bytes = encoder.encode(json).byteLength;
  if (bytes > MAX_DIAGNOSTIC_BYTES) throw new Error('Diagnostic too large');
  return { name, status: 'available', json, bytes };
}

function sizeOf(item: Collected): number {
  if (item.status === 'unavailable')
    return encoder.encode(JSON.stringify(item)).byteLength;
  // Count just the wrapper, replacing the four bytes of null with the
  // already measured value. Discarded provider results never need parsing.
  const wrapper = { name: item.name, status: item.status, value: null };
  return encoder.encode(JSON.stringify(wrapper)).byteLength - 4 + item.bytes;
}

function collectDiagnostic(
  provider: DiagnosticProvider,
  timers: Timers,
  deadlineMs: number
): Promise<Collected> {
  const name = providerName(provider);
  return new Promise((resolve) => {
    const controller = new AbortController();
    let complete = false;
    let handle: unknown;
    const finish = (diagnostic: Collected): void => {
      if (complete) return;
      complete = true;
      try {
        timers.clearTimeout(handle);
      } catch {
        controller.abort();
      }
      resolve(diagnostic);
    };
    const unavailable = (reason: string): void =>
      finish({ name, status: 'unavailable', reason });
    try {
      handle = timers.setTimeout(() => {
        unavailable('Timed out');
        controller.abort();
      }, deadlineMs);
    } catch {
      unavailable('Deadline unavailable');
      return;
    }
    void Promise.resolve()
      .then(() => provider.collect(controller.signal))
      .then(
        (value) => {
          try {
            if (!complete) finish(encode(name, value));
          } catch {
            unavailable('Could not serialize diagnostic');
          }
        },
        () => unavailable('Could not collect diagnostic')
      );
  });
}

export async function collectDiagnostics(
  providers: readonly DiagnosticProvider[],
  timers: Timers,
  deadlineMs: number,
  budgetBytes = 64_000
): Promise<readonly Diagnostic[]> {
  try {
    const diagnostics = await Promise.all(
      providers
        .slice(0, 20)
        .map((provider) => collectDiagnostic(provider, timers, deadlineMs))
    );
    let remaining = budgetBytes;
    return diagnostics.map((diagnostic) => {
      const size = sizeOf(diagnostic);
      if (size > remaining)
        return {
          name: diagnostic.name,
          status: 'unavailable' as const,
          reason: 'Diagnostic budget exceeded',
        };
      remaining -= size;
      return diagnostic.status === 'unavailable'
        ? diagnostic
        : {
            name: diagnostic.name,
            status: diagnostic.status,
            value: JSON.parse(diagnostic.json),
          };
    });
  } catch {
    return [
      {
        name: 'diagnostics',
        status: 'unavailable',
        reason: 'Could not collect diagnostics',
      },
    ];
  }
}
