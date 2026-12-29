import { inputDelay } from './experience-rules';
import { RECORDED_INTERACTION_TYPES } from './interaction-timing';

export type PaintSchedulers = {
  readonly frame: (run: () => void) => void;
  readonly task: (run: () => void) => void;
};

type InputListener = (event: { readonly timeStamp: number }) => void;

type InputSource = {
  addEventListener(
    type: string,
    listener: InputListener,
    options: AddEventListenerOptions
  ): void;
  removeEventListener(
    type: string,
    listener: InputListener,
    options: AddEventListenerOptions
  ): void;
};

export type InputsToPaint = {
  readonly hidden: () => void;
  readonly flushPainted: () => void;
  readonly release: () => void;
};

type PaintQueue = {
  installed: boolean;
  generation: number;
  framePending: boolean;
  taskPending: boolean;
  awaitingFrame: number[];
  awaitingTask: number[];
};

function clearQueue(queue: PaintQueue): void {
  queue.generation += 1;
  queue.framePending = false;
  queue.taskPending = false;
  queue.awaitingFrame = [];
  queue.awaitingTask = [];
}

function createPaintQueue(): PaintQueue {
  return {
    installed: true,
    generation: 0,
    framePending: false,
    taskPending: false,
    awaitingFrame: [],
    awaitingTask: [],
  };
}

function flushQueue(
  queue: PaintQueue,
  hidden: () => boolean,
  now: () => number,
  record: (ms: number | null) => void
): void {
  if (!queue.installed) return;
  if (hidden()) {
    queue.awaitingTask = [];
    return;
  }
  if (queue.awaitingTask.length === 0) return;
  const paintedAtMs = now();
  const batch = queue.awaitingTask;
  queue.awaitingTask = [];
  for (const eventAtMs of batch) record(inputDelay(eventAtMs, paintedAtMs));
}

export function installInputsToPaint(args: {
  readonly source: InputSource;
  readonly paint: PaintSchedulers;
  readonly now: () => number;
  readonly record: (ms: number | null) => void;
  readonly isHidden?: (() => boolean) | undefined;
}): InputsToPaint {
  const queue = createPaintQueue();
  const hidden = (): boolean => args.isHidden?.() === true;
  const flushPainted = (): void =>
    flushQueue(queue, hidden, args.now, args.record);
  const scheduleTask = (expected: number): void => {
    if (queue.taskPending) return;
    queue.taskPending = true;
    args.paint.task(() => {
      if (queue.generation !== expected) return;
      queue.taskPending = false;
      flushPainted();
    });
  };
  const scheduleFrame = (expected: number): void => {
    if (queue.framePending) return;
    queue.framePending = true;
    args.paint.frame(() => {
      if (queue.generation !== expected) return;
      queue.framePending = false;
      if (!queue.installed || hidden()) {
        queue.awaitingFrame = [];
        queue.awaitingTask = [];
        return;
      }
      if (queue.awaitingFrame.length === 0) return;
      queue.awaitingTask.push(...queue.awaitingFrame);
      queue.awaitingFrame = [];
      scheduleTask(expected);
    });
  };
  const input: InputListener = (event) => {
    if (!queue.installed || hidden()) return;
    queue.awaitingFrame.push(event.timeStamp);
    scheduleFrame(queue.generation);
  };
  const options = { capture: true, passive: true } as const;
  for (const type of RECORDED_INTERACTION_TYPES)
    args.source.addEventListener(type, input, options);
  return {
    hidden: () => clearQueue(queue),
    flushPainted,
    release: () => {
      queue.installed = false;
      clearQueue(queue);
      for (const type of RECORDED_INTERACTION_TYPES)
        args.source.removeEventListener(type, input, options);
    },
  };
}
