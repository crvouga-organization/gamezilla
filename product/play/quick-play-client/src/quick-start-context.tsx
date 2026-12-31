import { useLingui } from '@platform/lingui-solid-client/macro';
import { useOutcome } from '@platform/ui-semantic-client/semantic-action';
import { createContext, createSignal, untrack, useContext } from 'solid-js';
import type { QuickPlayKind } from './quick-play-kind';

export type QuickStart = {
  readonly wants: (kind: QuickPlayKind) => boolean;
  readonly easy?: () => boolean;
  readonly settle: () => void;
};

export function useLessonQuickStart(quick: QuickStart) {
  const [easy, setEasy] = createSignal(false);
  const start: QuickStart = {
    easy,
    wants: (kind) => (kind === 'computer' && easy()) || quick.wants(kind),
    settle: () => {
      if (untrack(easy)) setEasy(false);
      else quick.settle();
    },
  };
  return { start, requestEasy: () => setEasy(true) };
}

const NOTHING_WAITS: QuickStart = {
  wants: () => false,
  settle: () => undefined,
};

export const QuickStartContext = createContext<QuickStart>(NOTHING_WAITS);

export function useQuickStart(): QuickStart {
  return useContext(QuickStartContext);
}

export function useTellStillPlaying(): (running: string) => void {
  const { t } = useLingui();
  const report = useOutcome();
  return (running) => {
    report({
      result: 'deferred',
      message: t`A game of ${running} is still under way in your space. Finish it before starting another.`,
      testId: 'space-still-playing',
    });
  };
}
