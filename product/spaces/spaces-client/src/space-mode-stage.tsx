import { isDeferredDownloadError } from '@platform/async-client/deferred-component';
import { useLingui } from '@platform/lingui-solid-client/macro';
import {
  useLocalSearchParams,
  useRouter,
} from '@platform/ui-semantic-client/semantic-navigation';
import { Region } from '@platform/ui-semantic-client/semantic-section';
import { Failure } from '@platform/ui-semantic-client/semantic-state';
import {
  type QuickStart,
  QuickStartContext,
} from '@product/quick-play-client/quick-start-context';
import type { GameClientDefinition } from '@product/spaces-shared/game';
import type {
  SpaceModeCatalog,
  SpaceModeDefinition,
  SpaceModeEntry,
  SpaceModeNavigation,
} from '@product/spaces-shared/space-mode';
import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo, Errored, Show, untrack } from 'solid-js';
import { GameSetupModeContext, SpaceModeGameContext } from './game-setup-mode';
import type { LinkParams } from './space-mode-links';
import { spaceDetailHref } from './space-routes';
import { useSpaceScreenChrome } from './space-screen-chrome';
import { useSpaceSessionUi } from './space-session-ui-context';
import { DefineBackButton, GameChoicesName } from './spaces-nav-context';
import { useVisitedGameScreen } from './use-game-screen';
import { useQuickStartVisit } from './use-quick-start-visit';

type ActiveModeSelection = {
  readonly entry: SpaceModeEntry<SpaceModeDefinition, GameClientDefinition>;
  readonly game: GameClientDefinition;
};

type ActiveModeProps = {
  readonly active: Accessor<ActiveModeSelection | null>;
  readonly catalog: Accessor<SpaceModeCatalog>;
  readonly canSelect: Accessor<boolean>;
  readonly chooseGame: (gameId: string, arena?: string) => void;
  readonly takeArena: (gameId: string) => string | undefined;
  readonly offline: Accessor<boolean>;
  readonly easyBot: Accessor<boolean>;
  readonly requestEasyBot: () => void;
  readonly clearEasyBot: () => void;
};

function OfflineModeDownloadFallback(props: {
  readonly modeLabel: string;
  readonly canReturn: boolean;
  readonly onRetry: () => void;
  readonly onBackToModes: () => void;
}): JSX.Element {
  const { t } = useLingui();
  const backToModes = (): void => {
    props.onBackToModes();
    props.onRetry();
  };
  return (
    <Region purpose="recovery">
      <Show when={props.canReturn}>
        <DefineBackButton onPress={backToModes} label={t`Modes`} />
      </Show>
      <Failure
        scope="page"
        cause="offline"
        title={t`Couldn’t open ${props.modeLabel}`}
        body={t`Connect to the internet to download this screen, then try again. Anything already saved on this device is kept.`}
        retry={{ label: t`Try again`, onClick: props.onRetry }}
        secondary={
          props.canReturn
            ? { label: t`Back to modes`, cue: 'back', onClick: backToModes }
            : undefined
        }
      />
    </Region>
  );
}

function modeSegments(
  entry: SpaceModeEntry<SpaceModeDefinition, GameClientDefinition>,
  game: GameClientDefinition
) {
  const family = entry.familyOf(game.id);
  if (family === undefined) return [];
  return family.variants.flatMap((each) =>
    each.mode !== undefined
      ? [
          {
            key: each.id,
            label: each.mode.name,
            emblem: each.mode.emblem,
            players: each.players,
            actions: each.actions,
          },
        ]
      : []
  );
}

function useActiveModeBindings(props: ActiveModeProps) {
  const visited = useVisitedGameScreen();
  const router = useRouter();
  const sessionUi = useSpaceSessionUi();
  const params = useLocalSearchParams<LinkParams>();
  const current = () => props.active();
  const backToModes = () => {
    visited.showChoices();
    if (Object.keys(untrack(params)).length > 0)
      router.replace(spaceDetailHref(sessionUi.spaceId));
  };
  const visitQuickStart = useQuickStartVisit({
    gameId: () => current()?.game.id ?? '',
    screenFor: (kind) => {
      const id = current()?.game.id;
      return id === undefined
        ? undefined
        : props.catalog().resolveQuickPlay(id, kind)?.id;
    },
    startsOnceShown: (screen) =>
      props.catalog().entry(screen)?.mode.startsOnceShown === true,
    navigation: visited,
  });
  const quickStart: QuickStart = {
    easy: props.easyBot,
    wants: (kind) =>
      (kind === 'computer' && props.easyBot()) || visitQuickStart.wants(kind),
    settle: () => {
      if (untrack(props.easyBot)) props.clearEasyBot();
      else visitQuickStart.settle();
    },
  };
  const navigation: SpaceModeNavigation = {
    screen: visited.screen,
    show: visited.show,
    showInRoom: visited.showInRoom,
    showOwn: visited.showOwn,
    showHistory: visited.showHistory,
    backFromBoard: visited.backFromBoard,
    backToModes,
    openMode: visited.openMode,
    requestEasyBot: props.requestEasyBot,
  };
  return { current, backToModes, quickStart, navigation };
}

function SpaceModeGameProvider(props: {
  readonly active: Accessor<ActiveModeSelection | null>;
  readonly canSwitch: Accessor<boolean>;
  readonly chooseGame: (gameId: string, arena?: string) => void;
  readonly children: JSX.Element;
}): JSX.Element {
  const family = () => {
    const active = props.active();
    if (active === null) return '';
    return (
      active.entry.familyOf(active.game.id)?.family ??
      active.game.family ??
      active.game.id
    );
  };
  const modeGames = createMemo(() =>
    (props.active()?.entry.families ?? []).map((group) => ({
      id: group.primary.id,
      family: group.family,
      label: group.label,
      caption: group.primary.caption,
    }))
  );
  return (
    <SpaceModeGameContext
      value={{
        get modeId() {
          return props.active()?.entry.mode.id ?? '';
        },
        get modeLabel() {
          return props.active()?.entry.mode.label() ?? '';
        },
        get games() {
          return modeGames();
        },
        get selectedFamily() {
          return family();
        },
        get selectedGame() {
          return props.active()?.game.id ?? '';
        },
        get canSelect() {
          return props.canSwitch();
        },
        get onSelectGame() {
          return props.canSwitch() ? props.chooseGame : undefined;
        },
      }}
    >
      {props.children}
    </SpaceModeGameContext>
  );
}

function GameSetupModeProvider(props: {
  readonly active: Accessor<ActiveModeSelection | null>;
  readonly canSwitch: Accessor<boolean>;
  readonly chooseGame: (gameId: string, arena?: string) => void;
  readonly takeArena: (gameId: string) => string | undefined;
  readonly children: JSX.Element;
}): JSX.Element {
  return (
    <GameSetupModeContext
      value={{
        get gameName() {
          return props.active()?.game.mode?.game;
        },
        get segments() {
          const active = props.active();
          return active === null ? [] : modeSegments(active.entry, active.game);
        },
        get selected() {
          return props.active()?.game.id ?? '';
        },
        takeArena: () => {
          const id = props.active()?.game.id;
          return id === undefined ? undefined : props.takeArena(id);
        },
        get onSelect() {
          return props.canSwitch() ? props.chooseGame : undefined;
        },
      }}
    >
      {props.children}
    </GameSetupModeContext>
  );
}

function SpaceModeContextProviders(props: {
  readonly active: Accessor<ActiveModeSelection | null>;
  readonly canSwitch: Accessor<boolean>;
  readonly chooseGame: (gameId: string, arena?: string) => void;
  readonly takeArena: (gameId: string) => string | undefined;
  readonly children: JSX.Element;
}): JSX.Element {
  return (
    <SpaceModeGameProvider
      active={props.active}
      canSwitch={props.canSwitch}
      chooseGame={props.chooseGame}
    >
      <GameSetupModeProvider
        active={props.active}
        canSwitch={props.canSwitch}
        chooseGame={props.chooseGame}
        takeArena={props.takeArena}
      >
        {props.children}
      </GameSetupModeProvider>
    </SpaceModeGameProvider>
  );
}

export function ActiveSpaceModeContent(props: ActiveModeProps): JSX.Element {
  const chrome = useSpaceScreenChrome();
  const { current, backToModes, quickStart, navigation } =
    useActiveModeBindings(props);
  const mode = untrack(current)?.entry.mode;
  const ModeRender = mode?.Render;
  const canSwitch = () =>
    props.canSelect() || current()?.entry.mode.roomScope === 'local';

  return (
    <GameChoicesName name={chrome.spaceName}>
      <QuickStartContext value={quickStart}>
        <SpaceModeContextProviders
          active={current}
          canSwitch={canSwitch}
          chooseGame={props.chooseGame}
          takeArena={props.takeArena}
        >
          <Errored
            fallback={(error, reset) => {
              const thrown = untrack(error);
              if (!isDeferredDownloadError(thrown) || !untrack(props.offline))
                throw thrown;
              return (
                <OfflineModeDownloadFallback
                  modeLabel={current()?.entry.mode.label() ?? ''}
                  canReturn={props.canSelect()}
                  onRetry={reset}
                  onBackToModes={backToModes}
                />
              );
            }}
          >
            <Show when={ModeRender !== undefined ? current() : null}>
              {(shown) =>
                ModeRender === undefined ? null : (
                  <ModeRender
                    game={shown().game}
                    mode={shown().entry.mode}
                    navigation={navigation}
                  />
                )
              }
            </Show>
          </Errored>
        </SpaceModeContextProviders>
      </QuickStartContext>
    </GameChoicesName>
  );
}
