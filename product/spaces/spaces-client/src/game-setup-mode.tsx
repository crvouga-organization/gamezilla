import { useLingui } from '@platform/lingui-solid-client/macro';
import {
  Choice,
  SetupChoice,
} from '@platform/ui-semantic-client/semantic-selection';
import type {
  GameClientAction,
  GameClientMode,
  GameQuickActionKind,
} from '@product/spaces-shared/game';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import { createContext, Show, useContext } from 'solid-js';

export const GameSetupModeContext = createContext<{
  readonly gameName?: string | undefined;
  readonly label?: string | undefined;
  readonly segments: readonly {
    readonly key: string;
    readonly label: string;
    readonly emblem?: GameClientMode['emblem'];
    readonly players?: number | undefined;
    readonly actions?: readonly GameClientAction[] | undefined;
  }[];
  readonly selected: string;
  readonly onSelect: ((game: string, arena?: string) => void) | undefined;
  readonly takeArena?: () => string | undefined;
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

const modeArt = {
  duel: {
    solid: true,
    lines: 'M4 14a6 6 0 1 1 10 0l-1 1 2 8H3l2-8zM2 25h14v3H2z',
    accent: 'M18 12a6 6 0 1 1 10 0l-1 1 2 8H17l2-8zM16 23h14v3H16z',
  },
  'four-way': {
    solid: true,
    lines: 'M16 1l7 7-7 6-7-6zM16 31l7-7-7-6-7 6z',
    accent: 'M1 16l7-7 6 7-6 7zM31 16l-7-7-6 7 6 7z',
  },
  hill: {
    solid: true,
    lines: 'M5 24h22v4H5z',
    accent: 'M2 8l8 5 6-10 6 10 8-5-3 13H5z',
  },
};
function person(x: number, y: number, r: number) {
  return `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0M${x - 1.5 * r} ${y + 3 * r}a${1.5 * r} ${1.5 * r} 0 0 1 ${3 * r} 0z`;
}
const seats = {
  2: { solid: true, lines: person(8, 10, 4.6), accent: person(24, 10, 4.6) },
  3: {
    solid: true,
    lines: person(6, 9, 3.3) + person(26, 9, 3.3),
    accent: person(16, 15, 4.1),
  },
  4: {
    solid: true,
    lines: person(9, 5, 3) + person(23, 5, 3),
    accent: person(9, 20, 3) + person(23, 20, 3),
  },
};
export function modeArtwork(segment: {
  emblem?: GameClientMode['emblem'];
  players?: number | undefined;
}) {
  if (segment.emblem) return modeArt[segment.emblem];
  const count = segment.players;
  return count === 2 || count === 3 || count === 4 ? seats[count] : undefined;
}

type ModeProps = {
  activity: GameQuickActionKind;
  onOpen?: (() => void) | undefined;
  disabled?: boolean;
  arena?: string | undefined;
};
function useModeSelection(props: ModeProps) {
  const mode = useContext(GameSetupModeContext);
  const { t } = useLingui();
  const supported = () =>
    mode?.segments.filter(
      (segment) =>
        segment.actions === undefined ||
        segment.actions.some((action) => action.kind === props.activity)
    ) ?? [];
  const counts = () => isPlayerCountFamily(mode?.segments ?? []);
  const selection = {
    get label() {
      return mode?.label ?? (counts() ? t`Players` : t`Mode`);
    },
    get options() {
      return supported().map((segment) => ({
        art: modeArtwork(segment),
        key: segment.key,
        label: counts() ? String(segment.players) : segment.label,
        testid: Handles.gameMode(segment.key),
      }));
    },
    get value() {
      return mode?.selected ?? '';
    },
    get disabled() {
      return props.disabled === true || mode?.onSelect === undefined;
    },
    change: (id: string) => {
      if (counts() && props.arena !== undefined)
        mode?.onSelect?.(id, props.arena);
      else mode?.onSelect?.(id);
    },
    get dataSet() {
      return { testid: Handles.gameModes, value: mode?.selected };
    },
  };
  return { counts, selection };
}

/** A host selects the rules before opening a table or starting a search. */
export function GameSetupMode(props: ModeProps): JSX.Element {
  const { counts, selection } = useModeSelection(props);
  return (
    <Show when={selection.options.length > 1}>
      <Show
        when={counts()}
        fallback={
          <SetupChoice
            label={selection.label}
            onOpen={props.onOpen}
            value={selection.value}
            disabled={selection.disabled}
            options={selection.options}
            change={selection.change}
            dataSet={selection.dataSet}
          />
        }
      >
        <Choice
          purpose="mode"
          label={selection.label}
          value={selection.value}
          disabled={selection.disabled}
          options={selection.options}
          change={selection.change}
          dataSet={selection.dataSet}
        />
      </Show>
    </Show>
  );
}
