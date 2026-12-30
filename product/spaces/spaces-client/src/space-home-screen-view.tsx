import { present } from '@platform/assert-shared/present';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { ThemeBanner } from '@platform/ui-semantic-client/semantic-identity';
import {
  type AvailableGame,
  Gather,
  type SpacePerson,
  type SpaceViewerCan,
} from '@product/space-ui-client/visit';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';
import type { GameOutline } from './game-registry-source';
import {
  SPACE_QUICK_ACTIONS_TEST_ID,
  spaceQuickActions,
  useSpaceActionCopy,
} from './space-home-actions';
import { SpaceOffer } from './space-offer-context';
import { SpaceScreenNotice, useSpaceScreenChrome } from './space-screen-chrome';

export type SpaceHomeGame = GameOutline;

export type SpaceHomeScreenViewProps = {
  readonly offline?: boolean | undefined;
  readonly canDownload?: boolean | undefined;
  readonly games: readonly SpaceHomeGame[];
  readonly can: SpaceViewerCan;
  /**
   * `false` while it is not yet known whether this person hosts: the games
   * wait, so a host's first press is never taken as a guest's.
   */
  readonly roleKnown?: boolean | undefined;
  readonly onSelectGame: (gameId: string) => void;
  /** The tile or shortcut held until its game has downloaded (its key). */
  readonly opening?: string | undefined;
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

function sameLauncherGames(
  previous: readonly AvailableGame[],
  next: readonly AvailableGame[]
): boolean {
  return JSON.stringify(previous) === JSON.stringify(next);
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
  const games = createMemo(() => spaceLauncherGames(props.games), {
    equals: sameLauncherGames,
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
  return {
    chrome,
    presentCount,
    games,
    quickActions,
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
      offer={
        <>
          <Show when={model.chrome.theme !== 'default' && model.chrome.theme}>
            {(theme) => (
              <ThemeBanner
                palette={theme()}
                testId={Handles.spaceHomeTheme(theme())}
              >
                <Narrative purpose="body">{model.chrome.spaceName}</Narrative>
              </ThemeBanner>
            )}
          </Show>
          <SpaceOffer />
        </>
      }
      permissions={props.can}
      present={model.presentCount()}
      games={model.games()}
      quickActions={model.quickActions()}
      prepare={(key) => {
        if (!(props.canDownload ?? !props.offline)) return;
        const game = props.games.find((candidate) => candidate.id === key);
        void game?.preloadMenu?.().catch(() => undefined);
      }}
      choose={props.onSelectGame}
      opening={props.opening}
      open={(action) => {
        if (props.onSelectAction)
          props.onSelectAction(action.gameKey, action.screen);
        else props.onSelectGame(action.gameKey);
      }}
      references={{
        waiting: Handles.spaceHostChoosesGame,
        shortcuts: SPACE_QUICK_ACTIONS_TEST_ID,
        loading: Handles.spaceLoading,
      }}
    />
  );
}
