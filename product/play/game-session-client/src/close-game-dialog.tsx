import { useLingui } from '@platform/lingui-solid-client/macro';
import { Change } from '@platform/ui-semantic-client/semantic-surface';
import type { GameSession } from '@product/game-session-shared/game-session-state';
import type { JSX } from '@solidjs/web';
import { type Accessor, createSignal } from 'solid-js';

export function gameSessionHasOthers(game: GameSession, me: string): boolean {
  return game.sides.some((side) => {
    const { kind, person } = game[side];
    return (kind === 'person' || kind === 'invitation') && person !== me;
  });
}

export function useCloseGame(table: {
  readonly game: Accessor<GameSession | null>;
  readonly me: Accessor<string>;
  readonly close: (id: string) => Promise<void>;
}) {
  const [asked, setAsked] = createSignal<string | null>(null);
  const visible = () => {
    const game = table.game();
    return (
      asked() !== null && game?.id === asked() && game?.status === 'configuring'
    );
  };
  const close = async () => {
    const id = asked();
    if (id === null) return;
    await table.close(id);
    setAsked(null);
  };
  function Dialog(): JSX.Element {
    const { t } = useLingui();
    return (
      <Change
        consequence="destructive"
        visible={visible()}
        onClose={() => setAsked(null)}
        title={t`Close this game?`}
        message={t`Players who joined go back to the menu, and invitations end.`}
        submitLabel={t`Close game`}
        cancelLabel={t`Keep game`}
        successTitle={t`Game closed`}
        errorTitle={t`Couldn't close the game`}
        errorBody={t`The game is still open. Check your connection and try again.`}
        submitDataSet={{ testid: 'game-back-confirm' }}
        cancelDataSet={{ testid: 'game-back-stay' }}
        operation={close}
      />
    );
  }
  return {
    leave(game: GameSession): void {
      if (gameSessionHasOthers(game, table.me())) setAsked(game.id);
      else void table.close(game.id).catch(() => undefined);
    },
    Dialog,
  };
}
