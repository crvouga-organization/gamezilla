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
  readonly release: () => void;
};

export function installInputsToPaint(args: {
  readonly source: InputSource;
  readonly paint: PaintSchedulers;
  readonly now: () => number;
  readonly record: (ms: number | null) => void;
  readonly isHidden?: (() => boolean) | undefined;
}): InputsToPaint {
  let installed = true;
  let generation = 0;
  const hidden = (): boolean => args.isHidden?.() === true;
  const painted = (eventAtMs: number, expected: number) => (): void => {
    if (!installed || generation !== expected || hidden()) return;
    args.record(inputDelay(eventAtMs, args.now()));
  };
  const input: InputListener = (event) => {
    if (!installed || hidden()) return;
    const expected = generation;
    const done = painted(event.timeStamp, expected);
    args.paint.frame(() => {
      if (!installed || generation !== expected || hidden()) return;
      args.paint.task(done);
    });
  };
  const options = { capture: true, passive: true } as const;
  for (const type of RECORDED_INTERACTION_TYPES)
    args.source.addEventListener(type, input, options);
  return {
    hidden: () => {
      generation += 1;
    },
    release: () => {
      installed = false;
      generation += 1;
      for (const type of RECORDED_INTERACTION_TYPES)
        args.source.removeEventListener(type, input, options);
    },
  };
}
