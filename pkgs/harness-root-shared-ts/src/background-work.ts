export type BackgroundWork = {
  readonly start: (work: Promise<unknown>) => void;
  readonly complain: () => void;
};

export function createBackgroundWork(): BackgroundWork {
  const failures: unknown[] = [];
  return {
    start: (work) => {
      void work.catch((error: unknown) => {
        failures.push(error);
      });
    },
    complain: () => {
      const [failure] = failures;
      if (failure !== undefined)
        throw new Error('work in the background failed', { cause: failure });
    },
  };
}
