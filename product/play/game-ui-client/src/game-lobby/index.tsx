import { Trans } from '@platform/lingui-solid-client/macro';
import {
  type ScreenRefreshHandler,
  useScreenRefresh,
} from '@platform/ui-client/pull-to-refresh';
import { useScreenFocus } from '@platform/ui-client/screen-focus';
import { createScreenSlot } from '@platform/ui-client/screen-slot';
import { ScrollView } from '@platform/ui-client/scroll-view';

import { useLayoutMode } from '@platform/ui-client/use-layout-mode';
import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import { dataAttrs } from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import { GameEmblem, gameMotif, useGameMotif } from '../game-tile/index';
import styles from './game-lobby.module.css';

type GameModeFact = {
  id: string;
  label: JSX.Element;
  value: JSX.Element;
  testId?: string | undefined;
};

export type GameModeCardProps = {
  gameId?: string | undefined;
  /** The mode or player count under the game name. */
  eyebrow: JSX.Element;
  /** The game's name: the screen's `h1`. */
  title: JSX.Element;
  /** One or two plain sentences on what is played and how it is won. */
  summary?: JSX.Element | undefined;
  help?: JSX.Element;
  /** What is agreed, at a glance: up to three tiles in one row. */
  facts?: readonly GameModeFact[] | undefined;
  dataSet?: ComponentDataSet | undefined;
};

/**
 * `GameModeCard` -- what is about to be played, at the head of a lobby or a
 * search: the mode under the game's name, a line on the game, and what is
 * agreed (players, clock, rated or not) as a row of tiles. The game's
 * picture (`GameSubject`) stands beside its name, so the lobby opens
 * with the same face as the game's menu. Optional rules are available from the help button.
 *
 * @example
 * ```tsx
 * <GameModeCard
 *   eyebrow="Game session"
 *   title="Connect Four"
 *   summary="Line up four discs in a row before your opponent does."
 *   facts={[{ id: 'clock', label: 'Clock', value: 'Untimed' }]}
 * />
 * ```
 */
export function GameModeCard(props: GameModeCardProps): JSX.Element {
  const summary = createScreenSlot(() => props.summary);
  const motif = useGameMotif();
  return (
    <header
      class={styles['mode']}
      {...dataAttrs({ component: 'GameModeCard', ...props.dataSet })}
    >
      <div class={styles['modeHead']} data-layout="hero">
        <span class={styles['modeArt']}>
          <GameEmblem
            motif={props.gameId ? gameMotif(props.gameId) : motif()}
            size="cover"
          />
        </span>
        <div class={styles['modeWords']}>
          <h1 class="text textTitle min-w-0 break-words">{props.title}</h1>
          <div class={`text textCaption ${styles['eyebrow']}`}>
            {props.eyebrow}
          </div>
        </div>
        <div class={styles['modeHelp']}>{props.help}</div>
      </div>
      <Show when={summary.present()}>
        <p class={`text textBody ${styles['summary']}`}>{summary.content()}</p>
      </Show>
      <Show when={(props.facts?.length ?? 0) > 0}>
        <dl class={styles['facts']}>
          <For each={props.facts}>
            {(fact) => (
              <div class={styles['fact']} data-fact={fact.id}>
                <dt class="text textCaption">{fact.label}</dt>
                <dd
                  class={`text textLabel ${styles['factValue']}`}
                  data-testid={fact.testId}
                >
                  {fact.value}
                </dd>
              </div>
            )}
          </For>
        </dl>
      </Show>
    </header>
  );
}

export type GameLobbyDockProps = {
  /** Where the lobby stands, in one line (`Ready to start.`). */
  status?: JSX.Element | undefined;
  /** How many lines the status keeps room for, so a word that comes or goes moves nothing. */
  statusLines?: 1 | 2 | undefined;
  /** Keep the readiness command in place when Start appears above it. */
  reserveStart?: boolean | undefined;
  /** The one thing to do next, then at most one quiet alternative. */
  children: JSX.Element;
  dataSet?: ComponentDataSet | undefined;
};

/**
 * `GameLobbyDock` -- the lobby's command (`GameLobbyScreen`'s `dock`):
 * where the lobby stands, then the one thing to do next as a full-width
 * command.
 */
export function GameLobbyDock(props: GameLobbyDockProps): JSX.Element {
  const status = createScreenSlot(() => props.status);
  return (
    <div
      class={styles['dockColumn']}
      {...dataAttrs({ component: 'GameLobbyDock', ...props.dataSet })}
    >
      <Show when={props.statusLines !== undefined || status.present()}>
        <div
          class={styles['dockStatus']}
          data-lines={String(props.statusLines ?? 2)}
        >
          {status.content()}
        </div>
      </Show>
      <div
        class={styles['dockActions']}
        data-reserve-start={props.reserveStart ? '' : undefined}
      >
        {props.children}
      </div>
    </div>
  );
}

export type GameLobbyScreenProps = {
  /** Stable screen identifier rendered as `data-screen`. */
  screenId: string;
  /** The mode card, then the lobby's sections. They scroll above the dock. */
  children: JSX.Element;
  /**
   * A `GameLobbyDock`: at the foot of a phone, where the thumb is; directly
   * after the content on wide layouts, as in any form. Always in view.
   */
  dock?: JSX.Element | undefined;
  /** Optional settings or invitations below the roster. */
  aside?: JSX.Element | undefined;
  /** `full` for a lobby with a board to set up. Defaults to `menu`. */
  measure?: 'menu' | 'full' | undefined;
  /** Override pull-to-refresh, or pass `false` to disable. Disabled on `full` board lobbies. */
  onRefresh?: ScreenRefreshHandler | false | undefined;
  dataSet?: ComponentDataSet | undefined;
};

/**
 * `GameLobbyScreen` -- a game's lobby inside a host's chrome: one column at
 * a menu's measure, then the next action.
 *
 * @example
 * ```tsx
 * <GameLobbyScreen
 *   screenId="game-session-setup"
 *   dock={<GameLobbyDock status="Ready to start.">…</GameLobbyDock>}
 * >
 *   <GameModeCard … />
 *   <MenuSection title="Players">…</MenuSection>
 * </GameLobbyScreen>
 * ```
 */
export function GameLobbyScreen(props: GameLobbyScreenProps): JSX.Element {
  const mode = useLayoutMode();
  const screenRefresh = useScreenRefresh();
  const refresh = (): ScreenRefreshHandler | undefined => {
    if (props.onRefresh === false || props.measure === 'full') return undefined;
    return props.onRefresh ?? screenRefresh();
  };
  const dock = createScreenSlot(() => props.dock);
  let root: HTMLDivElement | undefined;
  useScreenFocus(
    () => root,
    () => props.screenId
  );
  return (
    <div
      ref={(el) => {
        root = el;
      }}
      class={styles['screen']}
      data-measure={props.measure ?? 'menu'}
      data-wide={String(mode() === 'wide')}
      data-docked={dock.present() ? 'true' : undefined}
      {...dataAttrs({
        component: 'GameLobbyScreen',
        ...props.dataSet,
        screen: props.screenId,
      })}
    >
      <ScrollView
        dataSet={{ 'lobby-scroll': 'true' }}
        scrollScope={props.screenId === 'game-history' ? 'archive' : undefined}
        grow
        self="stretch"
        width="full"
        paddingX={mode() === 'wide' ? undefined : 'lg'}
        paddingTop="sm"
        paddingBottom="xl"
        gap="md"
        measure={props.measure ?? 'menu'}
        measureAlign="center"
        onRefresh={refresh()}
      >
        {props.children}
        {props.aside}
      </ScrollView>
      <Show when={dock.present()}>
        <footer class={styles['dock']} data-inset={String(mode() !== 'wide')}>
          {dock.content()}
        </footer>
      </Show>
    </div>
  );
}

type PreparationRequest =
  | { activity: 'puzzle-feed'; title: string; help?: JSX.Element }
  | { activity: 'table'; id: string }
  | { activity: 'matchmaking'; stage: string };
/** Group the requirements for starting play with the next available action. */
export function Preparation(
  props: PreparationRequest & {
    /** The command that starts play: a `PreparationStep`, never in the content. */
    next: JSX.Element;
    /** What `next` acts on: the game's settings, or who to invite. */
    aside?: JSX.Element | undefined;
    children: JSX.Element;
  }
): JSX.Element {
  return (
    <GameLobbyScreen
      screenId={
        props.activity === 'puzzle-feed'
          ? 'puzzle-setup'
          : props.activity === 'table'
            ? props.id
            : `matchmaking-${props.stage}`
      }
      dataSet={
        props.activity === 'matchmaking'
          ? { testid: 'multiplayer-screen', stage: props.stage }
          : undefined
      }
      dock={props.next}
      aside={props.aside}
    >
      <Show when={props.activity === 'puzzle-feed'}>
        <GameModeCard
          title={props.activity === 'puzzle-feed' ? props.title : undefined}
          help={props.activity === 'puzzle-feed' ? props.help : undefined}
          eyebrow={<Trans>Rated practice</Trans>}
        />
      </Show>
      {props.children}
    </GameLobbyScreen>
  );
}
type Step =
  | {
      task: 'start';
      reserveStart?: boolean | undefined;
      progress: JSX.Element;
    }
  | { task: 'search'; progress: JSX.Element }
  | { task: 'opening' | 'return' | 'stop-search' | 'practice' };
/** Put progress above the current command and the quiet alternative below it. */
export function PreparationStep(
  props: Step & { children: JSX.Element; secondary?: JSX.Element }
): JSX.Element {
  return (
    <GameLobbyDock
      statusLines={
        props.task === 'start' || props.task === 'opening'
          ? 2
          : props.task === 'search'
            ? 1
            : undefined
      }
      status={'progress' in props ? props.progress : undefined}
      reserveStart={props.task === 'start' && props.reserveStart}
    >
      {props.children}
      {props.secondary}
    </GameLobbyDock>
  );
}
