import type {
  GameClientAction,
  GameQuickActionKind,
} from '@product/spaces-shared/game';
import { Handles } from '@product/test-ids-shared/handles';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { Choice } from '@platform/ui-semantic-client/semantic-selection';
import type { JSX } from '@solidjs/web';
import { createContext, Show, useContext } from 'solid-js';

export const GameSetupModeContext = createContext<{
  readonly gameName?: string | undefined;
  readonly label?: string | undefined;
  readonly segments: readonly {
    readonly key: string;
    readonly label: string;
    readonly players?: number | undefined;
    readonly actions?: readonly GameClientAction[] | undefined;
  }[];
  readonly selected: string;
  readonly onSelect: ((game: string) => void) | undefined;
} | null>(null);

export function useSetupGameName() {
  return useContext(GameSetupModeContext)?.gameName;
}

function isPlayerCountFamily(
  segments: readonly { readonly players?: number | undefined }[]
): boolean {
  const counts = segments
    .map((segment) => segment.players)
    .filter((count): count is number => count !== undefined);
  return (
    counts.length === segments.length &&
    counts.length > 1 &&
    new Set(counts).size === counts.length
  );
}

/** A host selects the rules before opening a table or starting a search. */
export function GameSetupMode(props: {
  activity: GameQuickActionKind;
  disabled?: boolean;
}): JSX.Element {
  const mode = useContext(GameSetupModeContext);
  const { t } = useLingui();
  const supported = () =>
    mode?.segments.filter(
      (segment) =>
        segment.actions === undefined ||
        segment.actions.some((action) => action.kind === props.activity)
    ) ?? [];
  const label = () =>
    mode?.label ?? (isPlayerCountFamily(supported()) ? t`Players` : t`Mode`);
  return (
    <Show when={mode !== null && supported().length > 1 ? mode : undefined}>
      {(choice) => (
        <Choice
          purpose="mode"
          label={label()}
          options={supported().map(({ key, label }) => ({
            key,
            label,
            testid: Handles.gameMode(key),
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
