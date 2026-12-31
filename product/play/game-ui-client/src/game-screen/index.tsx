import { useOptionalTimers } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { Button } from '@platform/ui-client/button';
import { EmbeddedScreen } from '@platform/ui-client/embedded-screen';
import { IconButton } from '@platform/ui-client/icon-button';
import { ListIcon } from '@platform/ui-client/icons';
import { Popover } from '@platform/ui-client/popover';
import { ScreenIntro } from '@platform/ui-client/screen-intro';
import { createScreenSlot } from '@platform/ui-client/screen-slot';
import { createScrollStop } from '@platform/ui-client/scroll-frame';
import {
  Details,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';
import { useSpaceSessionStatus } from '@platform/ui-semantic-client/semantic-session';
import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import { dataAttrs } from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, Show, untrack, useContext } from 'solid-js';
import { GameReadingsProvider, useBoardAnnouncing } from '../game-clock';
import { type GameTileMotif, useGameMotif } from '../game-tile/index';
import styles from '../game-ui.module.css';
import { ReplayHost, useReviewOffer } from '../game-watching/index';
import componentStyles from './game-screen.module.css';

/** Gives a board workspace a full-width container for responsive controls. */
export function GameColumn(props: {
  children: JSX.Element;
  headingRoom?: 'short' | undefined;
}): JSX.Element {
  return (
    <div
      class={`${styles['column']} ${componentStyles['column']}`}
      data-game-column
      data-heading-room={props.headingRoom}
      {...dataAttrs({ component: 'GameColumn' })}
    >
      {props.children}
    </div>
  );
}

export type GameScreenProps = {
  screenId: string;
  boardMenu?: JSX.Element;
  headingComponent?: string;
  title: JSX.Element;
  subtitle?: JSX.Element | undefined;
  /**
   * The game's facts on the title's own line, after it (`Unrated`, the
   * clock, how many watch), so they cost the board no row of their own;
   * they wrap under the title only when the line is too short.
   */
  facts?: JSX.Element | undefined;
  /**
   * The title names what the host's bar does not (a puzzle by its own
   * name, under a bar that names its game): a phone keeps it beside the
   * facts instead of leaving it for a listener only.
   */
  keepTitle?: boolean | undefined;
  /**
   * `short` for a game whose board needs the heading's spare room on a
   * short phone. It holds from the first frame and in every phase of the
   * game, so nothing under the heading moves when the board changes.
   */
  headingRoom?: 'short' | undefined;
  /**
   * The screen's own next command (a builder's next step), at the title's
   * end where it fits and under it where it does not: in the flow, so it
   * never covers the stage, and in the first screen without a card of its
   * own over the board.
   */
  actions?: JSX.Element | undefined;
  dataSet?: ComponentDataSet | undefined;
  children: JSX.Element;
};

function HeadingTools(props: {
  menu: ScreenSlot;
  roomTaken: boolean;
}): JSX.Element {
  return (
    <Show when={props.roomTaken}>
      <div class={componentStyles['tools']} data-board-menu="">
        {props.menu.content()}
      </div>
    </Show>
  );
}

/** Shows a game session with its title, match details, and play area. */
export function GameScreen(props: GameScreenProps): JSX.Element {
  return (
    <GameReadingsProvider>
      <ScreenContent {...props} />
    </GameReadingsProvider>
  );
}
function ScreenContent(props: GameScreenProps): JSX.Element {
  const scroll = createScrollStop();
  const facts = createScreenSlot(() => props.facts);
  const menu = createScreenSlot(() => props.boardMenu);
  const menuRoomTaken = createMemo<boolean>(
    (before) => before === true || menu.present()
  );
  return (
    <EmbeddedScreen
      screenId={props.screenId}
      width="full"
      fill
      compactInset="narrow"
      dataSet={{ component: 'GameScreen', ...props.dataSet }}
    >
      <GameColumn headingRoom={props.headingRoom}>
        <Show
          when={
            menuRoomTaken() ||
            facts.present() ||
            props.headingComponent !== undefined
          }
          fallback={
            <ScreenIntro
              title={props.title}
              subtitle={props.subtitle}
              actions={props.actions}
            />
          }
        >
          <div
            class={componentStyles['heading']}
            ref={scroll.ref}
            tabindex={scroll.tabIndex()}
            data-game-heading
            data-component={props.headingComponent ?? 'GameHeading'}
            data-keep-title={String(props.keepTitle === true)}
          >
            <div
              class={componentStyles['headingTitle']}
              data-game-heading-title=""
              {...dataAttrs({ component: 'GameHeadingTitle' })}
            >
              <ScreenIntro
                title={props.title}
                subtitle={props.subtitle}
                actions={props.actions}
              />
            </div>
            <div class={componentStyles['facts']} data-game-facts="">
              {facts.content()}
            </div>
            <HeadingTools menu={menu} roomTaken={menuRoomTaken()} />
          </div>
        </Show>
        {props.children}
      </GameColumn>
    </EmbeddedScreen>
  );
}

export type GameLayoutProps = {
  children: JSX.Element;
  /** Setup, invitation or waiting controls; beside the stage when wide. */
  setup?: JSX.Element | undefined;
  /**
   * What is said and done about the game in play (its status, its
   * commands): right under the stage on phones; under setup, heading the
   * rail, when wide.
   */
  controls?: JSX.Element | undefined;
  aside?: JSX.Element | undefined;
  /**
   * The stage is played on: on wide screens the board fills the column's
   * height and everything else is one panel beside it, headed by the title.
   */
  panel?: boolean | undefined;
  /**
   * The stage is only a preview (a game still being set up): on wide
   * screens setup takes the main column and the stage sits beside it, at
   * its top, at a preview's size.
   */
  stagePreview?: boolean | undefined;
  /**
   * The stage is a real-time game's arena, wider than it is tall: on wide
   * screens it takes the column's room beside a narrow rail (the players),
   * instead of a square board's measure beside a wide one.
   */
  arena?: boolean | undefined;
  /**
   * The stage is an editor's workspace: the stage takes the column's whole
   * width, as wide as a board and its rail, with nothing beside it.
   */
  workspace?: boolean | undefined;
  /**
   * Where the stage sits when everything stacks in one column: `start`
   * (the default) at the column's start edge; `center` in the middle, for a
   * board that stops short of the column so no strip opens on one side.
   */
  stageAlign?: 'start' | 'center' | undefined;
};

type ScreenSlot = ReturnType<typeof createScreenSlot>;

function LayoutStage(props: {
  slot: ScreenSlot;
  centred: boolean;
}): JSX.Element {
  return (
    <div
      class={[
        `${styles['stage']} ${componentStyles['stage']}`,
        {
          [componentStyles['centred'] ?? '']: props.centred,
        },
      ]}
      data-game-slot="stage"
    >
      {props.slot.content()}
    </div>
  );
}

function LayoutControls(props: {
  slot: ScreenSlot;
  centred: boolean;
}): JSX.Element {
  return (
    <Show when={props.slot.present()}>
      <div
        class={[
          styles['controls'],
          {
            [componentStyles['centred'] ?? '']: props.centred,
          },
        ]}
        data-game-slot="controls"
        {...dataAttrs({ component: 'GameControls' })}
      >
        {props.slot.content()}
      </div>
    </Show>
  );
}

function LayoutRail(props: {
  slot: ScreenSlot;
  centred: boolean;
}): JSX.Element {
  return (
    <Show when={props.slot.present()}>
      <div
        class={[
          styles['rail'],
          {
            [componentStyles['centred'] ?? '']: props.centred,
          },
        ]}
        data-game-slot="rail"
      >
        {props.slot.content()}
      </div>
    </Show>
  );
}

export function GameLayout(props: GameLayoutProps): JSX.Element {
  const stage = createScreenSlot(() => props.children);
  const setup = createScreenSlot(() => props.setup);
  const controls = createScreenSlot(() => props.controls);
  const aside = createScreenSlot(() => props.aside);
  const railRows = (): number =>
    [setup.present(), controls.present(), aside.present()].filter(Boolean)
      .length;
  const centred = (): boolean => props.stageAlign === 'center';
  return (
    <Show
      when={
        stage.present() ||
        setup.present() ||
        controls.present() ||
        aside.present()
      }
    >
      <div
        class={styles['layout']}
        style={{ '--game-rail-rows': String(Math.max(1, railRows())) }}
        data-has-stage={String(stage.present())}
        data-has-setup={String(setup.present())}
        data-has-aside={String(aside.present())}
        data-stage-preview={String(props.stagePreview === true)}
        data-panel={String(props.panel === true)}
        data-arena={String(props.arena === true)}
        data-workspace={String(props.workspace === true)}
        data-stage-align={props.stageAlign ?? 'start'}
        {...dataAttrs({ component: 'GameLayout' })}
      >
        <Show when={setup.present()}>
          <div class={styles['setup']}>{setup.content()}</div>
        </Show>
        <LayoutStage slot={stage} centred={centred()} />
        <LayoutControls slot={controls} centred={centred()} />
        <LayoutRail slot={aside} centred={centred()} />
      </div>
    </Show>
  );
}

export function useReplayHost() {
  const host = useContext(ReplayHost);
  if (host)
    createSteadyEffect(
      () => host,
      (current) => current.register()
    );
}

const denseBoards = new Set([
  'connect-four',
  'light-cycles',
  'light-cycles-3',
  'light-cycles-4',
  'word-tiles',
  'word-tiles-3',
  'word-tiles-4',
]);
type PlayActivity =
  | 'play'
  | 'result'
  | 'record'
  | 'study'
  | 'match'
  | 'practice'
  | 'puzzle'
  | 'lesson';

function atTheBoard(activity: PlayActivity): boolean {
  return activity === 'play' || activity === 'record' || activity === 'result';
}

function headingRoomOf(
  activity: PlayActivity,
  game: string | undefined
): 'short' | undefined {
  const contest = atTheBoard(activity) || activity === 'match';
  return contest && game === 'battleship' ? 'short' : undefined;
}

export function playPolicy(activity: PlayActivity, game: string | undefined) {
  const tight =
    atTheBoard(activity) && game !== undefined && denseBoards.has(game);
  const spacing =
    activity === 'lesson' ? 'narrow' : tight ? 'narrowest' : undefined;
  return {
    spacing,
    headingRoom: headingRoomOf(activity, game),
    retain:
      activity === 'lesson' || activity === 'study' || activity === 'puzzle',
  } as const;
}

export type MoveMenuProps = {
  count: number;
  latest: string | undefined;
  review: (() => void) | undefined;
  testId: string;
  history?: (() => void) | undefined;
  children: JSX.Element;
};
function useMoveNotice(props: MoveMenuProps) {
  const timers = useOptionalTimers();
  const [open, setOpen] = createSignal(false);
  const [notice, announce] = createSignal('');
  let previous = untrack(() => props.count);
  createSteadyEffect(
    () => props.count,
    (count) => {
      const advanced = count > previous;
      previous = count;
      const move = untrack(() => props.latest);
      if (!advanced || !move || !timers || untrack(open)) {
        announce('');
        return;
      }
      announce(move);
      const handle = timers.setTimeout(() => announce(''), 2000);
      return () => timers.clearTimeout(handle);
    }
  );
  return { open, setOpen, notice, announce };
}

/** Show the move record and review actions on demand. Announce new moves only while the menu is closed. A device that only watches opens the review from the space's own bar. While a lost connection pauses play, the menu stays and only its commands wait. */
export function BoardMoves(props: MoveMenuProps): JSX.Element {
  const device = useSpaceSessionStatus();
  const locked = () => device?.readOnly === true;
  const paused = () => device?.paused === true && !device.following;
  useReviewOffer(() => (locked() ? props.review : undefined));
  return (
    <Show when={!locked() || paused()}>
      <MoveMenu {...props} locked={locked()} />
    </Show>
  );
}

type LockableMenuProps = MoveMenuProps & { locked: boolean };

function MoveMenu(props: LockableMenuProps): JSX.Element {
  const { t } = useLingui();
  const { open, setOpen, notice, announce } = useMoveNotice(props);
  const spokenByBoard = useBoardAnnouncing();
  return (
    <div class={componentStyles['moves']}>
      <span
        class={componentStyles['notice']}
        role="status"
        aria-atomic="true"
        aria-hidden={spokenByBoard() ? 'true' : undefined}
        data-announcing={notice() ? '' : undefined}
      >
        <Show when={notice()} keyed>
          {(move) => <span>{move}</span>}
        </Show>
      </span>
      <Popover
        label={props.history ? t`Game history` : t`Move history`}
        placement="bottom-end"
        open={open()}
        onOpenChange={(value) => {
          setOpen(value);
          announce('');
        }}
        trigger={(trigger) => (
          <IconButton
            label={props.history ? t`Game history` : t`Move history`}
            aria-haspopup={trigger['aria-haspopup']}
            aria-expanded={trigger['aria-expanded']}
            onClick={trigger.onPress}
            dataSet={{ testid: 'board-moves' }}
          >
            <ListIcon size="md" tone="default" />
          </IconButton>
        )}
      >
        <div class={componentStyles['movePanel']}>
          <MenuActions {...props} close={() => setOpen(false)} />
          {props.children}
        </div>
      </Popover>
    </div>
  );
}

function MenuActions(
  props: LockableMenuProps & { close: () => void }
): JSX.Element {
  const { t } = useLingui();
  const run = (action: () => void) => {
    props.close();
    action();
  };
  return (
    <>
      <Show when={props.review}>
        {(review) => (
          <Button
            title={t`Review moves`}
            variant="outline"
            disabled={props.locked || props.count === 0}
            onClick={() => run(review())}
            dataSet={{ testid: props.testId }}
          />
        )}
      </Show>
      <Show when={props.history}>
        {(history) => (
          <Button
            title={t`History and stats`}
            variant="ghost"
            disabled={props.locked}
            onClick={() => run(history())}
            dataSet={{ testid: 'game-session-history-stats' }}
          />
        )}
      </Show>
    </>
  );
}

function useControls() {
  const { t } = useLingui();
  return {
    checkered: () =>
      t`Select a piece, then its destination. Use the arrow keys to move, Enter to select and Escape to cancel.`,
    discs: () =>
      t`Choose a column to drop a disc. Connect four horizontally, vertically or diagonally.`,
    fleet: () =>
      t`Choose a square on the targeting grid to fire. Switch to Your fleet to see incoming shots.`,
    cards: () =>
      t`Select cards to pass, then confirm. During a trick, follow the leading suit if you can.`,
    walls: () =>
      t`Select a reachable square to move. Select a gap to preview a wall, then confirm with Place wall.`,
    letters: () =>
      t`Choose a tile, then a square. Drag a tile to reposition it or select its rack slot to take it back.`,
    crates: () =>
      t`Tap a square to walk or a crate to push. Drag a crate to plan a push. Swipe or use the arrow keys to step.`,
    paths: () =>
      t`Drag from a number to trace a path. Tap a number to clear it. Use Enter to start or finish and the arrow keys to trace.`,
    court: () =>
      t`Drag up or down to move your paddle. On a shared court, use your half or use W and S on the left and the arrow keys on the right.`,
    trails: () =>
      t`Swipe to steer. On a keyboard, focus the arena and use the arrow keys or WASD. Select a rider to follow or release.`,
  } satisfies Record<GameTileMotif, () => string>;
}

/** Show the current objective and game controls on request. Omit the trigger when neither is available. */
export function BoardHelp(props: {
  objective?: string | undefined;
}): JSX.Element {
  const { t } = useLingui();
  const motif = useGameMotif();
  const controls = useControls();
  return (
    <Show when={Boolean(props.objective?.trim()) || motif() !== undefined}>
      <Details purpose="help" title={t`How to play`} toggleTestId="board-help">
        <Show when={props.objective?.trim()}>
          {(goal) => <Narrative purpose="body">{goal()}</Narrative>}
        </Show>
        <Show when={motif()}>
          {(game) => <Narrative purpose="body">{controls[game()]()}</Narrative>}
        </Show>
      </Details>
    </Show>
  );
}
