import { ChevronRightIcon } from '@pkgs/ui-root-client-ts/icons';
import {
  type ScreenRefreshHandler,
  useScreenRefresh,
} from '@pkgs/ui-root-client-ts/pull-to-refresh';
import { useScreenFocus } from '@pkgs/ui-root-client-ts/screen-focus';
import { createScreenSlot } from '@pkgs/ui-root-client-ts/screen-slot';
import { ScrollView } from '@pkgs/ui-root-client-ts/scroll-view';
import { SpeechBubble } from '@pkgs/ui-root-client-ts/speech-bubble';
import { StackVertical } from '@pkgs/ui-root-client-ts/stack';
import { useUiCue } from '@pkgs/ui-root-client-ts/theme-context';
import { useLayoutMode } from '@pkgs/ui-root-client-ts/use-layout-mode';
import type { ComponentDataSet } from '@pkgs/ui-root-shared-ts/component-id';
import { dataAttrs } from '@pkgs/ui-root-shared-ts/component-id';
import type { JSX } from '@solidjs/web';
import { Button as SdkButton } from '@ui-sdk/solid/button';
import { createSignal, createUniqueId, For, Show } from 'solid-js';
import { GameTile, useGameMotif } from '../game-tile/index';
import styles from './game-lobby.module.css';

export type GameModeFact = {
  id: string;
  label: JSX.Element;
  value: JSX.Element;
  testId?: string | undefined;
};

export type GameModeCardProps = {
  /** The mode, above the game's name (`Game session`, `Rated match`). */
  eyebrow: JSX.Element;
  /** The game's name: the screen's `h1`. */
  title: JSX.Element;
  /** One or two plain sentences on what is played and how it is won. */
  summary?: JSX.Element | undefined;
  /** What is agreed, at a glance: up to three tiles in one row. */
  facts?: readonly GameModeFact[] | undefined;
  dataSet?: ComponentDataSet | undefined;
};

/**
 * `GameModeCard` -- what is about to be played, at the head of a lobby or a
 * search: the mode over the game's name, a line on the game, and what is
 * agreed (players, clock, rated or not) as a row of tiles. The game's
 * picture (`GameSubject`) stands beside its name, so the lobby opens
 * with the same face as the game's menu. It only reads; nothing on it is
 * pressed.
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
      <div class={styles['modeHead']}>
        <Show when={motif()}>
          {(picture) => (
            <span class={styles['modeArt']}>
              <GameTile motif={picture()} size="cover" />
            </span>
          )}
        </Show>
        <div class={styles['modeWords']}>
          <p class={`text textCaption ${styles['eyebrow']}`}>{props.eyebrow}</p>
          <h1 class="text textTitle min-w-0 max-w-full break-words">
            {props.title}
          </h1>
        </div>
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
   * `aside` and `exit` closing the scrolling body. Defaults to `one`.
   */
  columns?: 'one' | 'two' | undefined;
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
  const split = (): boolean =>
    props.columns === 'two' &&
    mode() === 'wide' &&
    (slots.aside.present() || slots.dock.present() || slots.exit.present());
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

/** Keep the current choice in the lobby. Mount its editor only when requested. */
export function GameSetupDetails(props: {
  title: JSX.Element;
  value?: JSX.Element;
  testId: string;
  children: JSX.Element;
}): JSX.Element {
  const cue = useUiCue();
  const [open, setOpen] = createSignal(false);
  const id = createUniqueId();
  return (
    <>
      <SdkButton
        type="button"
        class={`${styles['details']} clickable clickableTint text textLabel`}
        aria-controls={open() ? id : undefined}
        aria-expanded={open() ? 'true' : 'false'}
        data-testid={open() ? `${props.testId}-close` : props.testId}
        onClick={() => {
          cue('choose');
          setOpen((value) => !value);
        }}
      >
        {props.title}
        <span class={styles['detailsValue']}>{props.value}</span>
        <ChevronRightIcon size="md" />
      </SdkButton>
      <Show when={open()}>
        <StackVertical id={id} gap="md">
          {props.children}
        </StackVertical>
      </Show>
    </>
  );
}

/**
 * `GameLobbySetupBoard` -- where the person arranges their own private setup
 * (a fleet, a hand) before the game. A menu-width lobby that holds one widens
 * on a wide window so the setup board has room, and the board can tell it is
 * being arranged rather than played.
 *
 * @example
 * ```tsx
 * <GameLobbySetupBoard>{setupBoard}</GameLobbySetupBoard>
 * ```
 */
export function GameLobbySetupBoard(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  return <div data-place="private-setup">{props.children}</div>;
}
