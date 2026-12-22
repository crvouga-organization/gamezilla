import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { useOutcome } from '@pkgs/ui-semantic-client-ts/semantic-action';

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
