import { Trans } from '@platform/lingui-solid-client/macro';
import { useNavigationState } from '@platform/ui-semantic-client/semantic-navigation';
import { useCan } from '@product/permissions-client/use-can';
import type { AppGrantKey } from '@product/permissions-shared/permission-catalog';
import {
  GameSetupMode,
  SpaceGameSelect,
} from '@product/spaces-client/game-setup-mode';
import {
  DefineBackButton,
  useGameChoicesName,
} from '@product/spaces-client/spaces-nav-context';
import { useScreenPlace } from '@product/turn-game-client/use-screen-place';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createMemo,
  dynamicComponent,
  Show,
  untrack,
} from 'solid-js';
import type { GamePreference } from './game-preferences';
import {
  type GameSettings,
  type GameSettingsNode,
  type GameSettingsRow,
  type GameSettingsTree,
  gameSettingsBehind,
  gameSettingsChild,
  gameSettingsHandle,
  gameSettingsNodeShown,
  gameSettingsPermissions,
  gameSettingsRows,
  gameSettingsTree,
} from './game-settings';
import {
  GamePreferenceRows,
  type GamePreferenceStates,
  useGamePreferencesReset,
} from './game-settings-controls';
import {
  type GameSettingsRowView,
  GameSettingsScreenView,
  type GameSettingsSectionView,
} from './game-settings-screen-view';

function useSettingsPermissions(
  tree: GameSettingsTree
): (permission: AppGrantKey) => boolean {
  const decisions = new Map<AppGrantKey, Accessor<boolean>>(
    gameSettingsPermissions(tree).map((permission) => [
      permission,
      useCan(permission),
    ])
  );
  return (permission) => decisions.get(permission)?.() ?? false;
}

function SettingsTitle(): JSX.Element {
  return <Trans>Settings</Trans>;
}

function DeviceOnly(): JSX.Element {
  return <Trans>These settings apply on this device only.</Trans>;
}

function settingsSections(
  gameId: string,
  node: GameSettingsNode,
  rows: readonly GameSettingsRow[],
  states: GamePreferenceStates
): GameSettingsSectionView[] {
  return rows.flatMap((row) => {
    const opens = row.opens;
    if (opens.kind !== 'preferences') return [];
    const Title = row.title;
    const Summary = opens.subtitle;
    return [
      {
        key: row.key,
        title: <Title />,
        summary: Summary === undefined ? undefined : <Summary />,
        controls: (
          <GamePreferenceRows
            gameId={gameId}
            place={gameSettingsChild(node.place, row.key)}
            preferences={opens.preferences}
            states={states}
          />
        ),
      },
    ];
  });
}

function onwardRows(
  gameId: string,
  node: GameSettingsNode,
  rows: readonly GameSettingsRow[]
): GameSettingsRowView[] {
  return rows
    .filter((row) => row.opens.kind === 'group')
    .map((row) => {
      const Title = row.title;
      const Caption = row.caption;
      return {
        key: row.key,
        title: <Title />,
        caption: Caption === undefined ? undefined : <Caption />,
        testId: gameSettingsHandle(gameId, node.place, row.key),
        opens: gameSettingsChild(node.place, row.key),
      };
    });
}

function shownPreferences(
  rows: readonly GameSettingsRow[]
): readonly GamePreference[] {
  return rows.flatMap((row) =>
    row.opens.kind === 'preferences' ? row.opens.preferences : []
  );
}

export function GameSettingsGroup(props: {
  gameId: string;
  node: GameSettingsNode;
  rows: readonly GameSettingsRow[];
  onOpen: (place: { readonly screen: string }) => void;
  onBack: () => void;
}): JSX.Element {
  const defaults = untrack(() =>
    useGamePreferencesReset(shownPreferences(props.rows))
  );
  const subtitle = (): (() => JSX.Element) | undefined =>
    props.node.opens.subtitle ??
    (props.node.parent === null ? DeviceOnly : undefined);
  const Title = dynamicComponent(() => props.node.row?.title ?? SettingsTitle);
  const Subtitle = dynamicComponent(subtitle);
  return (
    <GameSettingsScreenView
      place={props.node.place}
      title={<Title />}
      subtitle={subtitle() === undefined ? undefined : <Subtitle />}
      gameControl={
        props.node.parent === null ? (
          <>
            <SpaceGameSelect />
            <GameSetupMode />
          </>
        ) : undefined
      }
      sections={settingsSections(
        props.gameId,
        props.node,
        props.rows,
        defaults.states
      )}
      rows={onwardRows(props.gameId, props.node, props.rows)}
      onReset={defaults.changed() ? defaults.reset : undefined}
      onOpen={props.onOpen}
      onBack={props.onBack}
    />
  );
}

/**
 * A game's settings in a space: the platform draws the tree the game
 * declared (`GameClient.settings`). A row that holds preferences is a
 * section of its group's page, so every setting is one screen away; only a
 * group of groups opens a screen of its own. Which group shows is this
 * device's own place; Back walks up the tree and, from the root, returns to
 * the game's menu.
 */
export function GameSettingsScreen(props: {
  gameId: string;
  settings: GameSettings;
  onBack: () => void;
}): JSX.Element {
  const tree = untrack(() => gameSettingsTree(props.settings));
  const nav = useScreenPlace(
    tree.places,
    () => 'open' as const,
    useNavigationState('game-settings-place')
  );
  const can = useSettingsPermissions(tree);
  const choices = useGameChoicesName();
  const node = createMemo(() => gameSettingsNodeShown(tree, nav.place(), can));
  const rows = createMemo(() => gameSettingsRows(node(), can));
  const back = (): void => {
    const behind = gameSettingsBehind(tree, node().place);
    if (behind === null) props.onBack();
    else nav.open(behind);
  };
  return (
    <>
      <DefineBackButton
        onPress={back}
        label={node().parent === null ? choices() : undefined}
      />
      <Show when={rows()} keyed>
        {(shown) => (
          <GameSettingsGroup
            gameId={props.gameId}
            node={node()}
            rows={shown}
            onOpen={nav.open}
            onBack={back}
          />
        )}
      </Show>
    </>
  );
}
