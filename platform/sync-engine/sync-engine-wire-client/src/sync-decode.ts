import type { ActorDefinition } from '@platform/actor-shared/actor';
import { processWire } from './sync-wire';

type DecodeTask = Extract<
  Parameters<typeof processWire>[0],
  { kind: 'decode' }
>;
type DecodeResult = Extract<
  Awaited<ReturnType<typeof processWire>>,
  { kind: 'decode' | 'invalid' }
>;

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export const syncDecode: ActorDefinition<DecodeTask, DecodeResult> = {
  name: 'sync-decode',
  concurrency: 6,
  input(value): value is DecodeTask {
    if (!record(value)) return false;
    const { kind, bytes, queryCount } = value;
    return (
      kind === 'decode' &&
      bytes instanceof Blob &&
      (queryCount === undefined || Number.isSafeInteger(queryCount))
    );
  },
  output(value): value is DecodeResult {
    if (!record(value)) return false;
    const { kind, message } = value;
    if (kind === 'invalid') return typeof message === 'string';
    return kind === 'decode' && 'value' in value;
  },
  create: () => async (task) => {
    const result = await processWire(task, true);
    if (result.kind === 'decode' || result.kind === 'invalid') return result;
    return { kind: 'invalid', message: 'Invalid sync reply' };
  },
};
