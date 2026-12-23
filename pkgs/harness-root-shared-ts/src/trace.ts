import type { JsonValue } from './json';

type TraceRecord =
  | {
      readonly type: 'choice';
      readonly id: string;
      readonly index: number;
      readonly size: number;
      readonly consumed: boolean;
    }
  | {
      readonly type: 'task_create';
      readonly taskId: number;
      readonly at: number;
      readonly label?: string;
    }
  | {
      readonly type: 'task_fire';
      readonly taskId: number;
      readonly at: number;
    }
  | {
      readonly type: 'network';
      readonly op: string;
      readonly from: string;
      readonly to: string;
      readonly detail?: JsonValue;
    };

export type TraceRecorder = {
  readonly enabled: boolean;
  readonly record: (e: TraceRecord) => void;
  readonly records: () => readonly TraceRecord[];
};

export const NOOP_TRACE_RECORDER: TraceRecorder = {
  enabled: false,
  record() {
    return undefined;
  },
  records: () => [],
};

export function createTraceRecorder(): TraceRecorder {
  const buf: TraceRecord[] = [];
  return {
    enabled: true,
    record(e) {
      buf.push(e);
    },
    records: () => buf.slice(),
  };
}
