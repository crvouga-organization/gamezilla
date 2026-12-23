import type { ListenOptions, PageLifecycle } from './page-lifecycle';

type Hear<Heard extends readonly unknown[]> = (...heard: Heard) => void;

function hearers<Heard extends readonly unknown[]>() {
  let known: readonly {
    readonly hear: Hear<Heard>;
    readonly first: boolean;
  }[] = [];
  return {
    listen: (
      hear: Hear<Heard>,
      { first = false, signal }: ListenOptions = {}
    ) => {
      const entry = { hear, first };
      const stop = (): void => {
        known = known.filter((other) => other !== entry);
      };
      if (signal?.aborted) return stop;
      known = [...known, entry];
      signal?.addEventListener('abort', stop, { once: true });
      return stop;
    },
    tell: (...heard: Heard): void => {
      const told = known;
      for (const { hear } of [
        ...told.filter(({ first }) => first),
        ...told.filter(({ first }) => !first),
      ])
        hear(...heard);
    },
  };
}

export type InMemoryPage = {
  readonly page: PageLifecycle;
  readonly setHidden: (isHidden: boolean) => void;
  readonly leave: (mayReturn: boolean) => void;
  readonly comeBack: (isRestored: boolean, atMs?: number) => void;
  readonly freeze: () => void;
  readonly resume: () => void;
};

export function createInMemoryPage({
  announcesFreezing = true,
  isHidden: startsHidden = false,
} = {}): InMemoryPage {
  let hidden = startsHidden;
  const visibility = hearers<[isHidden: boolean]>();
  const leaving = hearers<[mayReturn: boolean]>();
  const returning = hearers<[isRestored: boolean, atMs: number]>();
  const freezing = hearers<[]>();
  const resuming = hearers<[]>();
  return {
    page: {
      isHidden: () => hidden,
      announcesFreezing: () => announcesFreezing,
      onVisibility: visibility.listen,
      onLeave: leaving.listen,
      onReturn: returning.listen,
      onFreeze: freezing.listen,
      onResume: resuming.listen,
    },
    setHidden: (isHidden) => {
      if (hidden === isHidden) return;
      hidden = isHidden;
      visibility.tell(isHidden);
    },
    leave: (mayReturn) => leaving.tell(mayReturn),
    comeBack: (isRestored, atMs = 0) => returning.tell(isRestored, atMs),
    freeze: () => freezing.tell(),
    resume: () => resuming.tell(),
  };
}
