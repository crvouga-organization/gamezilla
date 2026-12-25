export type ListenOptions = {
  readonly first?: boolean;
  readonly signal?: AbortSignal;
};

type Listen<Heard extends readonly unknown[] = []> = (
  hear: (...heard: Heard) => void,
  options?: ListenOptions
) => () => void;

export type PageLifecycle = {
  readonly isHidden: () => boolean;
  readonly announcesFreezing: () => boolean;
  readonly onVisibility: Listen<[isHidden: boolean]>;
  readonly onLeave: Listen<[mayReturn: boolean]>;
  readonly onReturn: Listen<[isRestored: boolean, atMs: number]>;
  readonly onFreeze: Listen;
  readonly onResume: Listen;
};
