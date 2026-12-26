import { Trans } from '@platform/lingui-solid-client/macro';
import {
  type ScreenRefreshHandler,
  useScreenRefresh,
} from '@platform/ui-client/pull-to-refresh';
import { useScreenFocus } from '@platform/ui-client/screen-focus';
import { createScreenSlot } from '@platform/ui-client/screen-slot';
import { ScrollView } from '@platform/ui-client/scroll-view';
import { SpeechBubble } from '@platform/ui-client/speech-bubble';
import { useLayoutMode } from '@platform/ui-client/use-layout-mode';
import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import { dataAttrs } from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import { GameTile, gameMotif, useGameMotif } from '../game-tile/index';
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
          <GameTile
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

export type GameOpponentCardProps = {
  /** The opponent's picture, an `Avatar` at 64px. */
  avatar: JSX.Element;
  /** Who it is (`Bot (medium)`). */
  name: JSX.Element;
  /** Under the name: the side it plays. */
  caption?: JSX.Element | undefined;
  /** What the opponent says, in a bubble beside its picture. */
  line?: string | undefined;
  /** How it plays, chosen right on the card (a `GameChoiceGrid`). */
  children?: JSX.Element | undefined;
  dataSet?: ComponentDataSet | undefined;
};

/**
 * `GameOpponentCard` -- who the person is about to play, in a lobby: the
 * opponent's picture with what it says beside it, its name, and the choice
 * of how it plays under them. The opponent is chosen on the card itself,
 * with no screen of its own to open.
 *
 * @example
 * ```tsx
 * <GameOpponentCard
 *   avatar={<Avatar kind="bot" size={64} />}
 *   name="Bot (medium)"
 *   caption="Plays Black"
 *   line="I play a steady game."
 * >
 *   <GameChoiceGrid label="Strength" … />
 * </GameOpponentCard>
 * ```
 */
export function GameOpponentCard(props: GameOpponentCardProps): JSX.Element {
  const caption = createScreenSlot(() => props.caption);
  const choices = createScreenSlot(() => props.children);
  const speech = () => props.line?.trim();
  const identity = (): JSX.Element => (
    <div class={styles['opponentWords']} data-inline={String(!!speech())}>
      <div class="text textLabel min-w-0 break-words">{props.name}</div>
      <Show when={caption.present()}>
        <div class={`text textCaption ${styles['opponentCaption']}`}>
          {caption.content()}
        </div>
      </Show>
    </div>
  );
  return (
    <section
      class={styles['opponent']}
      {...dataAttrs({ component: 'GameOpponentCard', ...props.dataSet })}
    >
      <div class={styles['opponentHead']}>
        <div class={styles['opponentFace']}>{props.avatar}</div>
        <Show when={speech()} fallback={identity()}>
          {(line) => <SpeechBubble text={line()} numberOfLines={1} />}
        </Show>
      </div>
      <Show when={speech()}>{identity()}</Show>
      <Show when={choices.present()}>{choices.content()}</Show>
    </section>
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
 * `GameLobbyDock` -- the lobby's command, pinned to the foot of the screen
 * (`GameLobbyScreen`'s `dock`): where the lobby stands, then the one thing
 * to do next as a full-width command under the thumb.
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
  /** The mode card, then the lobby's sections. They scroll under the dock. */
  children: JSX.Element;
  /** A `GameLobbyDock`: stays at the foot of the screen. */
  dock?: JSX.Element | undefined;
  /**
   * `two` gives a wide host a second column beside the lobby: `aside`, the
   * dock under it, then `exit`. A phone keeps one column either way, with
   * `aside` and `exit` closing the scrolling body. `auto` splits only
   * when the aside has content. Defaults to `one`.
   */
  columns?: 'one' | 'two' | 'auto' | undefined;
  /** What the command acts on (the game's settings, who to invite), beside the body when wide. */
  aside?: JSX.Element | undefined;
  /** The way out of the lobby (cancel), kept after and apart from the dock. */
  exit?: JSX.Element | undefined;
  /** `full` for a lobby with a board to set up. Defaults to `menu`. */
  measure?: 'menu' | 'full' | undefined;
  /** Override pull-to-refresh, or pass `false` to disable. Disabled on `full` board lobbies. */
  onRefresh?: ScreenRefreshHandler | false | undefined;
  dataSet?: ComponentDataSet | undefined;
};

/**
 * `GameLobbyScreen` -- a game's lobby inside a host's chrome: one column at
 * a menu's measure that scrolls, over a dock that never does. The command
 * that moves the lobby on (get ready, start, find an opponent) is always in
 * the same place, however long the roster above it grows. On a wide host
 * the dock closes the column instead, right under the lobby, so the
 * command is never a pane's height away from what it acts on.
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
  const slots: LobbySlots = {
    dock: createScreenSlot(() => props.dock),
    aside: createScreenSlot(() => props.aside),
    exit: createScreenSlot(() => props.exit),
  };
  const split = () => mode() === 'wide' && splitLobby(props.columns, slots);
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
      data-columns={split() ? 'two' : 'one'}
      {...dataAttrs({
        component: 'GameLobbyScreen',
        ...props.dataSet,
        screen: props.screenId,
      })}
    >
      <ScrollView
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
        <Show when={!split()}>
          {slots.aside.content()}
          {slots.exit.content()}
        </Show>
      </ScrollView>
      <LobbyFoot slots={slots} split={split()} inset={mode() !== 'wide'} />
    </div>
  );
}

type LobbySlots = Record<
  'dock' | 'aside' | 'exit',
  ReturnType<typeof createScreenSlot>
>;

function splitLobby(
  columns: GameLobbyScreenProps['columns'],
  slots: LobbySlots
): boolean {
  if (columns === 'auto') return slots.aside.present();
  return (
    columns === 'two' &&
    (slots.aside.present() || slots.dock.present() || slots.exit.present())
  );
}

function LobbyFoot(props: {
  slots: LobbySlots;
  split: boolean;
  inset: boolean;
}): JSX.Element {
  return (
    <Show
      when={props.split}
      fallback={
        <Show when={props.slots.dock.present()}>
          <footer class={styles['dock']} data-inset={String(props.inset)}>
            {props.slots.dock.content()}
          </footer>
        </Show>
      }
    >
      <aside class={styles['side']}>
        {props.slots.aside.content()}
        <Show when={props.slots.dock.present()}>
          <footer class={styles['dock']} data-inset="false">
            {props.slots.dock.content()}
          </footer>
        </Show>
        <Show when={props.slots.exit.present()}>
          <div class={styles['sideExit']}>{props.slots.exit.content()}</div>
        </Show>
      </aside>
    </Show>
  );
}

type PreparationRequest =
  | { activity: 'puzzle'; help?: JSX.Element }
  | { activity: 'table'; id: string }
  | { activity: 'matchmaking'; stage: string };
/** Group the requirements for starting play with the next available action. */
export function Preparation(
  props: PreparationRequest & {
    next?: JSX.Element;
    /** Wide hosts split for visible settings. Override for a fixed arrangement. */
    arrangement?: 'column' | 'beside' | undefined;
    /** What `next` acts on: the game's settings, or who to invite. */
    aside?: JSX.Element | undefined;
    /** The way out (cancel), after and apart from `next`. */
    exit?: JSX.Element | undefined;
    children: JSX.Element;
  }
): JSX.Element {
  return (
    <GameLobbyScreen
      screenId={
        props.activity === 'puzzle'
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
      columns={
        props.arrangement === 'beside'
          ? 'two'
          : props.arrangement === 'column'
            ? 'one'
            : 'auto'
      }
      aside={props.aside}
      exit={props.exit}
    >
      <Show when={props.activity === 'puzzle'}>
        <GameModeCard
          title={<Trans>Puzzles</Trans>}
          help={props.activity === 'puzzle' ? props.help : undefined}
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
      statusLines={props.task === 'start' ? 2 : undefined}
      status={'progress' in props ? props.progress : undefined}
      reserveStart={props.task === 'start' && props.reserveStart}
    >
      {props.children}
      {props.secondary}
    </GameLobbyDock>
  );
}
