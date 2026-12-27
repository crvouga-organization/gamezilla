import { useLingui } from '@platform/lingui-solid-client/macro';
import { useOutcome } from '@platform/ui-semantic-client/semantic-action';
import type { GameSession } from '@product/game-session-shared/game-session-state';
import type { Accessor } from 'solid-js';

export function useHostClosedNotice(table: {
  readonly game: Accessor<GameSession | null>;
  readonly me: Accessor<string>;
}): () => void {
  const { t } = useLingui();
  const report = useOutcome();
  return () => {
    const game = table.game();
    if (!game || game.tournamentPairing || game.creator === table.me()) return;
    report({
      result: 'deferred',
      message: t`The host closed this game before it started.`,
      testId: 'game-session-host-closed',
    });
  };
}
