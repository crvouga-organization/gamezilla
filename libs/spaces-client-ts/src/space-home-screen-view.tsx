import type { GameClientAction } from '@libs/spaces-shared-ts/game';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { useShownChoice } from '@pkgs/clock-client-ts/solid';
import {
  type AvailableGame,
  Gather,
  type SpacePerson,
  type SpaceViewerCan,
} from '@pkgs/space-ui-client-ts/visit';
import { useSpaceSessionStatus } from '@pkgs/ui-semantic-client-ts/semantic-session';
import type { JSX } from '@solidjs/web';
import { createMemo } from 'solid-js';
import {
  SPACE_HOME_INVITE_TEST_ID,
  SPACE_QUICK_ACTIONS_TEST_ID,
  spaceQuickActions,
  useSpaceActionCopy,
} from './space-home-actions';
import { SpaceOffer } from './space-offer-context';
import { SpaceScreenNotice, useSpaceScreenChrome } from './space-screen-chrome';

export type SpaceHomeGame = {
  readonly id: string;
  readonly title: string;
  readonly players?: number | undefined;
  readonly bots: boolean;
  readonly preloadMenu?: () => Promise<unknown>;
  readonly family?: string | undefined;
  readonly mode?: { readonly game: string } | undefined;
  readonly actions?: readonly GameClientAction[] | undefined;
};

export type SpaceHomeScreenViewProps = {
  readonly offline?: boolean | undefined;
  readonly games: readonly SpaceHomeGame[];
  readonly can: SpaceViewerCan;
  /**
   * `false` while it is not yet known whether this person hosts: the games
   * wait, so a host's first press is never taken as a guest's.
   */
  readonly roleKnown?: boolean | undefined;
  readonly onSelectGame: (gameId: string) => void;
  readonly recentActionKeys?: readonly string[] | undefined;
  readonly onSelectAction?:
    | ((gameId: string, screen: string) => void)
    | undefined;
};

export function spaceLauncherGames(
  games: readonly SpaceHomeGame[]
): readonly AvailableGame[] {
  const families = Map.groupBy(games, (game) => game.family ?? game.id);
  return [...families].map(([family, modes]) => {
    const opens =
      modes.find((mode) => mode.id === family) ?? present(modes[0], 'modes[0]');
    const counts = [...new Set(modes.map((mode) => mode.players ?? 1))].sort(
      (a, b) => a - b
    );
    return {
      key: opens.id,
      name: opens.mode?.game ?? opens.title,
      players: { counts, bots: modes.some((mode) => mode.bots) },
      testId: Handles.gameMenu(opens.id),
    };
  });
}

export function spaceHomePeople(
  people: readonly SpacePerson[]
): readonly SpacePerson[] {
  return people.map((person) => ({
    ...person,
    status: person.status ?? (person.host === true ? 'choosing' : 'watching'),
  }));
}

function useSpaceHomeModel(props: SpaceHomeScreenViewProps) {
  const chrome = useSpaceScreenChrome();
  const actionCopy = useSpaceActionCopy();
  const presentCount = createMemo(() =>
    Math.max(1, chrome.presentCount ?? chrome.people.length)
  );
  const presentPeople = createMemo(() => chrome.presentPeople ?? []);
  const games = createMemo(() => spaceLauncherGames(props.games));
  const session = useSpaceSessionStatus();
  const invite = createMemo(() => {
    const share = chrome.onShare;
    const alone =
      presentCount() === 1 && !props.offline && session?.readOnly !== true;
    return props.can.chooseGame && alone && share !== undefined
      ? { onPress: share, testId: SPACE_HOME_INVITE_TEST_ID }
      : undefined;
  });
  const quickActions = createMemo(() =>
    props.can.chooseGame
      ? spaceQuickActions(
          props.games,
          props.offline ? 1 : presentCount(),
          props.recentActionKeys ?? [],
          actionCopy
        )
      : []
  );
  const { opening, openAfterShowing } = useShownChoice();
  const onAction = (action: {
    readonly key: string;
    readonly gameKey: string;
    readonly screen: string;
  }): void => {
    openAfterShowing(action.key, () => {
      if (props.onSelectAction !== undefined) {
        props.onSelectAction(action.gameKey, action.screen);
        return;
      }
      props.onSelectGame(action.gameKey);
    });
  };
  const onChoose = (key: string): void =>
    openAfterShowing(key, () => props.onSelectGame(key));
  return {
    chrome,
    presentCount,
    presentPeople,
    games,
    quickActions,
    invite,
    opening,
    onAction,
    onChoose,
  };
}

/** Choose a game or resume a recent activity with the people in this space. */
export function SpaceHomeScreenView(
  props: SpaceHomeScreenViewProps
): JSX.Element {
  const model = useSpaceHomeModel(props);
  return (
    <Gather
      visit={model.chrome}
      notice={<SpaceScreenNotice />}
      roleKnown={props.roleKnown !== false}
      offer={<SpaceOffer />}
      permissions={props.can}
      present={model.presentCount()}
      people={model.presentPeople()}
      games={model.games()}
      quickActions={model.quickActions()}
      invite={model.invite()}
      prepare={(key) => {
        if (!props.can.chooseGame || props.offline) return;
        const game = props.games.find((candidate) => candidate.id === key);
        void game?.preloadMenu?.().catch(() => undefined);
      }}
      choose={model.onChoose}
      opening={model.opening()}
      open={model.onAction}
      references={{
        waiting: Handles.spaceHostChoosesGame,
        shortcuts: SPACE_QUICK_ACTIONS_TEST_ID,
        loading: Handles.spaceLoading,
      }}
    />
  );
}
