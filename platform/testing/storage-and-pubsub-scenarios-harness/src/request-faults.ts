import { createFaultRecorder } from '@platform/test-runtime-shared/fault-sites';

export const REQUEST_LOSSES = ['requestIsLost', 'answerIsLost'] as const;
export type RequestTrouble = (typeof REQUEST_LOSSES)[number];

export function requestChoice(action: string) {
  return action === 'answerIsLost'
    ? { action, phase: 'before-ack' as const }
    : { action };
}

export function acceptsRequestPosition(args: readonly unknown[]): boolean {
  const [at] = args;
  return (
    args.length === 0 ||
    (args.length === 1 &&
      typeof at === 'number' &&
      Number.isSafeInteger(at) &&
      at > 1)
  );
}

export function createRequestRecorder() {
  const recorder = createFaultRecorder();
  const occupied = new Set<number | 'publisher'>();
  return {
    ...recorder,
    watch(...actions: string[]) {
      occupied.clear();
      return recorder.watch(...actions);
    },
    visitCaller(caller: number | 'publisher', armed: boolean) {
      if (armed) occupied.add(caller);
      return !occupied.has(caller);
    },
  };
}

export type RequestRecorder = ReturnType<typeof createRequestRecorder>;
