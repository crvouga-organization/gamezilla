import { GameSetupModeContext } from '@libs/spaces-client-ts/game-setup-mode';
import { t } from '@lingui/core/macro';
import { Choice } from '@pkgs/ui-semantic-client-ts/semantic-selection';
import { createMemo, createSignal, Show, useContext } from 'solid-js';

export function useHistoryMode(
  initial: () => string,
  tournaments: () => boolean = () => false
) {
  const family = useContext(GameSetupModeContext);
  const [picked, select] = createSignal<{ from: string; id: string }>();
  const modes = createMemo(() =>
    family?.segments.some((m) => m.key === initial()) ? family.segments : []
  );
  const gameId = createMemo(() => {
    const choice = picked();
    return choice?.from === initial() &&
      modes().some((m) => m.key === choice.id)
      ? choice.id
      : initial();
  });
  const prefix = () => (tournaments() ? 'tournament-mode' : 'history-mode');
  const control = () => (
    <Show when={modes().length > 1}>
      <Choice
        purpose="mode"
        label={
          tournaments() ? t`Tournament game mode` : t`Game history by mode`
        }
        options={modes().map((segment) => ({
          ...segment,
          testid: prefix() + '-' + segment.key,
        }))}
        value={gameId()}
        change={(id) => select({ from: initial(), id })}
        dataSet={{ testid: prefix() }}
      />
    </Show>
  );
  return { gameId, control };
}
