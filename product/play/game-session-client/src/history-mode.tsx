import { t } from '@lingui/core/macro';
import {
  Choice,
  SetupChoice,
} from '@platform/ui-semantic-client/semantic-selection';
import {
  GameSetupModeContext,
  modeArtwork,
  SpaceGameSelect,
} from '@product/spaces-client/game-setup-mode';
import { createMemo, createSignal, Show, useContext } from 'solid-js';

export function useHistoryMode(initial: () => string, tournaments = false) {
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
  const prefix = tournaments ? 'tournament-mode' : 'history-mode';
  const options = () =>
    modes().map((segment) => ({
      ...segment,
      art: modeArtwork(segment),
      testid: prefix + '-' + segment.key,
    }));
  const change = (id: string) => select({ from: initial(), id });
  const control = () => (
    <>
      <SpaceGameSelect />
      <Show when={modes().length > 1}>
        {tournaments ? (
          <SetupChoice
            label={t`Tournament game mode`}
            options={options()}
            value={gameId()}
            change={change}
            dataSet={{ testid: prefix }}
          />
        ) : (
          <Choice
            purpose="mode"
            label={t`Game history by mode`}
            options={options()}
            value={gameId()}
            change={change}
            dataSet={{ testid: prefix }}
          />
        )}
      </Show>
    </>
  );
  return { gameId, control };
}
