import { useHoldGameScreen } from '@libs/spaces-client-ts/use-game-screen';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Change } from '@pkgs/ui-semantic-client-ts/semantic-surface';
import { type Accessor, createSignal } from 'solid-js';

export function usePuzzleExit(unfinished: Accessor<string | null>) {
  // Navigation runs synchronously, before the room publishes the cleared board.
  let exiting = false;
  useHoldGameScreen(() => !exiting && unfinished() !== null);
  const [asked, setAsked] = createSignal<{
    id: string;
    leave: () => void;
  } | null>(() => {
    unfinished();
    return null;
  });
  const request = (leave: () => void) => {
    const id = unfinished();
    if (id === null) return leave();
    setAsked({ id, leave });
  };
  const close = () => setAsked(null);
  const Dialog = () => (
    <Change
      consequence="destructive"
      visible={asked() !== null}
      onClose={close}
      title={<Trans>Exit puzzle?</Trans>}
      message={<Trans>Minimize the space to keep the puzzle open.</Trans>}
      submitLabel={<Trans>Exit puzzle</Trans>}
      cancelLabel={<Trans>Keep playing</Trans>}
      successTitle={<Trans>Puzzle closed</Trans>}
      submitDataSet={{ testid: 'game-back-confirm' }}
      cancelDataSet={{ testid: 'game-back-stay' }}
      operation={async () => {
        const choice = asked();
        close();
        if (!choice || choice.id !== unfinished()) return;
        exiting = true;
        try {
          choice.leave();
        } finally {
          exiting = false;
        }
      }}
    />
  );
  return { request, Dialog };
}
