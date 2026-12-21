import type {
  GameClientAction,
  GameQuickActionKind,
} from '@libs/spaces-shared-ts/game';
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
    readonly actions?: readonly GameClientAction[] | undefined;
  }[];
  readonly selected: string;
  readonly onSelect: ((game: string) => void) | undefined;
} | null>(null);

export function useSetupGameName() {
  return useContext(GameSetupModeContext)?.gameName;
}

/** A host selects the rules before opening a table or starting a search. */
export function GameSetupMode(props: {
  activity: GameQuickActionKind;
  disabled?: boolean;
  /** Put away what is set up for the shown mode before another is chosen. */
  leave?: (() => Promise<void>) | undefined;
}): JSX.Element {
  const mode = useContext(GameSetupModeContext);
  const { t } = useLingui();
  const supported = () =>
    mode?.segments.filter(
      (segment) =>
        segment.actions === undefined ||
        segment.actions.some((action) => action.kind === props.activity)
    ) ?? [];
  return (
    <Show when={mode !== null && supported().length > 1 ? mode : undefined}>
      {(choice) => (
        <Choice
          purpose="mode"
          label={t`Mode`}
          options={supported().map(({ key, label }) => ({
            key,
            label,
            testid: Handles.gameMode(key),
          }))}
          value={choice().selected}
          disabled={props.disabled === true || choice().onSelect === undefined}
          change={(id) => {
            const select = choice().onSelect;
            if (select === undefined || id === choice().selected) return;
            const leave = props.leave;
            if (leave === undefined) return select(id);
            void leave().then(
              () => select(id),
              () => undefined
            );
          }}
          dataSet={{ testid: Handles.gameModes }}
        />
      )}
    </Show>
  );
}
