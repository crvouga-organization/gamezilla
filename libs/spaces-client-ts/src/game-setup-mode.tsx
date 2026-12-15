import { Handles } from '@libs/test-ids-shared-ts/handles';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Choice } from '@pkgs/ui-semantic-client-ts/semantic-selection';
import type { JSX } from '@solidjs/web';
import { createContext, Show, useContext } from 'solid-js';

export const GameSetupModeContext = createContext<{
  readonly gameName?: string | undefined;
  readonly segments: readonly {
    readonly key: string;
    readonly label: string;
  }[];
  readonly selected: string;
  readonly takeShortcut?: () => string | undefined;
  readonly onSelect: ((game: string) => void) | undefined;
} | null>(null);

/** A local press can launch its destination once. A shared route alone never starts play. */
export const GameLaunchContext = createContext<
  (screen: string) => 'play' | 'local' | 'room' | undefined
>(() => undefined);

export function useGameLaunch(screen: string) {
  return useContext(GameLaunchContext)(screen);
}

/** Keep the heading stable as the host switches rules. */
export function useSetupGameName() {
  return useContext(GameSetupModeContext)?.gameName;
}

/** A host selects the rules before opening a table or starting a search. */
export function GameSetupMode(props: { disabled?: boolean }): JSX.Element {
  const mode = useContext(GameSetupModeContext);
  const { t } = useLingui();
  return (
    <Show when={mode !== null && mode.segments.length > 1 ? mode : undefined}>
      {(choice) => (
        <Choice
          purpose="mode"
          label={t`Mode`}
          options={choice().segments.map((segment) => ({
            ...segment,
            testid: Handles.gameMode(segment.key),
          }))}
          value={choice().selected}
          disabled={props.disabled === true || choice().onSelect === undefined}
          change={(id) => choice().onSelect?.(id)}
          dataSet={{ testid: Handles.gameModes }}
        />
      )}
    </Show>
  );
}
