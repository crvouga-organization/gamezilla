export type StrayErrors = {
  readonly listen: (hear: (error: unknown) => void) => () => void;
  readonly settle?: () => Promise<void>;
};

export type Hearing = {
  readonly settle: () => Promise<void>;
  readonly stop: () => void;
};

const sources = new Set<StrayErrors>();

export function reportStrayErrors(source: StrayErrors): () => void {
  sources.add(source);
  return () => {
    sources.delete(source);
  };
}

export function hearStrayErrors(hear: (error: unknown) => void): Hearing {
  const heard = [...sources];
  const stops = heard.map(({ listen }) => listen(hear));
  return {
    settle: async () => {
      for (const { settle } of heard) await settle?.();
    },
    stop: () => {
      for (const stop of stops) stop();
    },
  };
}
