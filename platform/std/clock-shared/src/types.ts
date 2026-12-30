export type Clock = {
  readonly now: () => number;
};

export type Timers = {
  readonly setTimeout: (fn: () => void, ms: number) => unknown;
  readonly clearTimeout: (handle: unknown) => void;
  readonly setInterval: (fn: () => void, ms: number) => unknown;
  readonly clearInterval: (handle: unknown) => void;
};

export type Paint = {
  readonly request: (draw: (at: number) => void) => number;
  readonly cancel: (handle: number) => void;
};
