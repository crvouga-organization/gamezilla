import { useLingui } from '@platform/lingui-solid-client/macro';
import { useOutcome } from '@platform/ui-semantic-client/semantic-action';
import { createContext, useContext } from 'solid-js';
import type { QuickPlayKind } from './quick-play-kind';

export type QuickStart = {
  readonly wants: (kind: QuickPlayKind) => boolean;
  readonly easy?: () => boolean;
  readonly settle: () => void;
};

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
