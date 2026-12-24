export type TabLockOptions = {
  readonly ifAvailable?: boolean;
  readonly signal?: AbortSignal;
};

export type TabLocks = {
  readonly hold: <T>(
    name: string,
    options: TabLockOptions,
    work: (isMine: boolean) => T | Promise<T>
  ) => Promise<T>;
  readonly held: () => Promise<readonly string[]>;
};
