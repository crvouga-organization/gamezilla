import { GameCommandBar } from '@pkgs/game-ui-client-ts/game-action-bar';
import { ReplayHost } from '@pkgs/game-ui-client-ts/game-screen';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Bar, BarAction } from '@pkgs/ui-root-client-ts/app-bar';
import {
  useAppFrameGlobalStatus,
  useAppFrameNotifications,
} from '@pkgs/ui-root-client-ts/app-frame-chrome';
import { Button } from '@pkgs/ui-root-client-ts/button';
import type { IconComponent } from '@pkgs/ui-root-client-ts/create-icon';
import { IconButton } from '@pkgs/ui-root-client-ts/icon-button';
import {
  ActivityIcon,
  ChevronLeftIcon,
  LogOutIcon,
  Maximize2Icon,
  Minimize2Icon,
  PowerIcon,
  RefreshCwIcon,
  SettingsIcon,
  UsersIcon,
} from '@pkgs/ui-root-client-ts/icons';
import { useWithinMain } from '@pkgs/ui-root-client-ts/landmarks';
import type { UiCueChoice } from '@pkgs/ui-root-client-ts/theme-context';
import { ToastStack } from '@pkgs/ui-root-client-ts/toast-stack';
import { useLayoutMode } from '@pkgs/ui-root-client-ts/use-layout-mode';
import { VisuallyHidden } from '@pkgs/ui-root-client-ts/visually-hidden';
import type { ComponentDataSet } from '@pkgs/ui-root-shared-ts/component-id';
import { dataAttrs } from '@pkgs/ui-root-shared-ts/component-id';
import {
  SessionState,
  type SpaceSessionStatus,
  useSpaceSessionStatus,
} from '@pkgs/ui-semantic-client-ts/semantic-session';
import { DecisionSubject } from '@pkgs/ui-semantic-client-ts/semantic-state';
import type { JSX } from '@solidjs/web';
import {
  createContext,
  createEffect,
  createSignal,
  Show,
  untrack,
  useContext,
} from 'solid-js';
import type { SpacePersonCapability } from '../space-person-actions';
import type { SpacePerson } from '../space-types';
import { activityTone, type SpaceUpdate, spaceDataSet } from '../space-types';
import { SpacePresence } from './space-presence';
import styles from './space-shell.module.css';

function createBoardView() {
  const [flipped, setFlipped] = createSignal(false);
  return {
    flipped,
    flip: () => setFlipped((value) => !value),
  };
}

const LiveBoards = createContext<ReturnType<typeof createStageClaims> | null>(
  null
);

function createStageClaims() {
  const [count, setCount] = createSignal(0);
  return {
    active: () => count() > 0,
    register() {
      setCount((n) => n + 1);
      return () => {
        setCount((n) => n - 1);
      };
    },
  };
}

function useStageBlocked(session: SpaceSessionStatus | null) {
  const live = useContext(LiveBoards);
  const replays = useContext(ReplayHost);
  return () =>
    session?.readOnly === true &&
    !replays?.active() &&
    !(session.liveReadOnly === false && live?.active());
}

export function useLiveBoardControls(active: () => boolean) {
  const boards = useContext(LiveBoards);
  if (boards)
    createEffect(active, (enabled) =>
      enabled ? boards.register() : undefined
    );
}

const BoardView = createContext<ReturnType<typeof createBoardView> | null>(
  null
);

export function useBoardView() {
  return useContext(BoardView);
}

export function BoardViewActions(props: {
  readonly canFlip?: boolean | undefined;
  readonly focus?: boolean | undefined;
  readonly size?: 'sm' | undefined;
}): JSX.Element {
  const view = useBoardView();
  const [focused, setFocused] = createSignal(false);
  const { t } = useLingui();
  return (
    <Show when={view} keyed>
      {(current) => (
        <>
          <Show when={props.canFlip}>
            <Button
              title={t`Flip board`}
              icon={RefreshCwIcon}
              size={props.size}
              intent="neutral"
              variant="outline"
              aria-pressed={current.flipped()}
              onClick={current.flip}
              dataSet={{ testid: 'space-flip-board', action: 'flip-board' }}
            />
          </Show>
          <Show when={props.focus}>
            <Button
              title={focused() ? t`Show details` : t`Focus board`}
              icon={focused() ? Minimize2Icon : Maximize2Icon}
              size={props.size}
              intent="neutral"
              variant="outline"
              aria-pressed={focused()}
              onClick={() => setFocused((value) => !value)}
              dataSet={{ testid: 'space-focus-board', action: 'focus-board' }}
            />
          </Show>
        </>
      )}
    </Show>
  );
}

export function SpaceSessionStatusProvider(
  props: SpaceSessionStatus & { readonly children: JSX.Element }
): JSX.Element {
  const view = createBoardView();
  const live = createStageClaims();
  const replays = createStageClaims();
  return (
    <SessionState value={props}>
      <LiveBoards value={live}>
        <ReplayHost value={replays}>
          <BoardView value={view}>{props.children}</BoardView>
        </ReplayHost>
      </LiveBoards>
    </SessionState>
  );
}

export type SpaceShellTestIds = {
  back?: string | undefined;
  title?: string | undefined;
  name?: string | undefined;
  people?: string | undefined;
  activity?: string | undefined;
  settings?: string | undefined;
  leave?: string | undefined;
  stop?: string | undefined;
  minimize?: string | undefined;
};

export type SpaceShellChrome = {
  /** The space's name: the title of a screen that names nothing itself. */
  spaceName: string;
  /**
   * Accessible context for the current screen: `Choose game`, `Chess`, `Game history`.
   * It changes with the screen; the space's name stands in when unset.
   */
  title?: string | undefined;
  onBack: () => void;
  /**
   * What back says it goes to; "Back to spaces" by default. A stage that
   * goes back inside the space names that place instead (`Back to Chess`).
   */
  backLabel?: string | undefined;
  /**
   * Back is out of reach: a person following another device cannot move
   * the room, so its Back is shown disabled instead of doing nothing.
   */
  backDisabled?: boolean | undefined;
  /** Connected people, grouped by account across viewing devices. */
  people?: readonly SpacePerson[] | undefined;
  onMembers?: (() => void) | undefined;
  onActivity?: (() => void) | undefined;
  activity?: SpaceUpdate | null | undefined;
  onSettings?: (() => void) | undefined;
  onLeave?: (() => void) | undefined;
  onStop?: (() => void) | undefined;
  onMinimize?: (() => void) | undefined;
  /**
   * Under row 1: a refused change, the host gone offline. Rendered once;
   * nothing shows while it renders nothing.
   */
  notice?: JSX.Element | undefined;
  testIds?: SpaceShellTestIds | undefined;
};

export type SpaceScreenChrome = SpaceShellChrome & {
  /**
   * A space action was chosen on a person (`SpacePersonActionId`:
   * `readyUp`, `removeFromSpace`, `inviteFriend`, …).
   */
  onPersonAction: (personId: string, action: string) => void;
  /** The optional person actions the product can carry out; none by default. */
  personCapabilities?: readonly SpacePersonCapability[] | undefined;
};

export type SpaceShellProps = SpaceShellChrome & {
  /** Row 2: what the space is doing now. */
  children: JSX.Element;
  /**
   * `heading` (default): the title is the screen's `h1`. `context`: the
   * screen in the stage brings its own heading (one not yet on a
   * template), so the title is plain text beside back and never the first
   * heading on the page.
   */
  nameAs?: 'heading' | 'context' | undefined;
  /**
   * `scroll` (default): the stage scrolls on its own when its content is
   * taller than the room left (choices, history, settings pages). `fixed`:
   * the content owns the room (a board over an action bar) and nothing
   * scrolls.
   */
  stage?: 'scroll' | 'fixed' | undefined;
  dataSet?: ComponentDataSet | undefined;
};

/**
 * An open space: its `SpaceBar` (in place of the app bar) over a
 * scrollable page or a fixed game stage. The whole shell carries the
 * `live-space` transition name, so minimizing shrinks it into the pill.
 */
export function SpaceShell(props: SpaceShellProps): JSX.Element {
  const mode = useLayoutMode();
  const session = useSpaceSessionStatus();
  const nested = useWithinMain();
  const blocked = useStageBlocked(session);
  const keyboardScroll = () =>
    session?.readOnly === true ? { tabindex: 0 } : {};
  const lastingNoticeWhenDrawn = untrack(
    () => session?.transientNotice === false
  );
  const atHead = () =>
    !session?.transientNotice &&
    (lastingNoticeWhenDrawn || session?.paused === true);
  return (
    <div
      class={styles['shell']}
      data-space-session={session ? '' : undefined}
      data-layout={mode()}
      {...dataAttrs({ component: 'SpaceShell', ...props.dataSet })}
    >
      <SpaceBar {...props} />
      <ToastStack
        persistent={session?.readOnly === true}
        placement={atHead() ? 'top' : 'above-commands'}
        reserve={atHead()}
        dataSet={{ component: 'SpaceSessionNotice' }}
      >
        {session?.content}
      </ToastStack>
      <ToastStack dataSet={{ component: 'SpaceNotice' }}>
        {props.notice}
      </ToastStack>
      <div
        role={nested ? 'region' : 'main'}
        aria-label={nested ? (props.title ?? props.spaceName) : undefined}
        class={`${styles['stage']} flex-1`}
        data-space-row="stage"
        data-settles="together"
        data-scroll={props.stage ?? 'scroll'}
        {...keyboardScroll()}
      >
        <fieldset disabled={blocked()} class={styles['controls']}>
          {props.children}
        </fieldset>
      </div>
      <Show when={session?.readOnly && mode() !== 'wide'}>
        <div class={styles['viewActions']} data-view-actions>
          <GameCommandBar>
            <BoardViewActions canFlip focus />
          </GameCommandBar>
        </div>
      </Show>
    </div>
  );
}

export type SpaceBarProps = SpaceShellChrome & {
  /** See `SpaceShellProps.nameAs`. */
  nameAs?: 'heading' | 'context' | undefined;
};

type BarButtonProps = {
  action: string;
  label: string;
  shortLabel: string;
  icon: IconComponent;
  destructive?: boolean;
  cue?: UiCueChoice | undefined;
  disabled?: boolean | undefined;
  testId?: string | undefined;
  onPress: (() => void) | undefined;
};

function BarButton(props: BarButtonProps): JSX.Element {
  const mode = useLayoutMode();
  const dataSet = () => spaceDataSet({ action: props.action }, props.testId);
  return (
    <Show when={props.onPress} keyed>
      {(press) => (
        <Show
          when={mode() === 'wide'}
          fallback={
            <IconButton
              label={props.label}
              size="lg"
              tooltip="default"
              tooltipPlacement="left"
              cue={
                props.cue ??
                (props.destructive ? 'press-destructive' : 'press-secondary')
              }
              onClick={press}
              disabled={props.disabled}
              dataSet={dataSet()}
            >
              <props.icon
                size="lg"
                color={props.destructive ? 'destructive' : 'icon'}
              />
            </IconButton>
          }
        >
          <Button
            title={props.shortLabel}
            aria-label={props.label}
            size="sm"
            icon={props.icon}
            intent={props.destructive ? 'danger' : 'neutral'}
            variant={props.destructive ? 'outline' : 'solid'}
            cue={props.cue}
            onClick={press}
            disabled={props.disabled}
            dataSet={dataSet()}
          />
        </Show>
      )}
    </Show>
  );
}

type ActivityFaceProps = {
  activity: SpaceUpdate | null | undefined;
  dataSet: ComponentDataSet;
  onPress: () => void;
};

function WideActivityButton(props: ActivityFaceProps): JSX.Element {
  const { t } = useLingui();
  return (
    <Button
      title={t`Activity`}
      aria-label={t`Space activity`}
      size="sm"
      icon={ActivityIcon}
      intent="neutral"
      variant="solid"
      onClick={props.onPress}
      dataSet={props.dataSet}
    />
  );
}

function CompactActivityButton(props: ActivityFaceProps): JSX.Element {
  const { t } = useLingui();
  const name = (): string =>
    [t`Space activity`, props.activity?.text].filter(Boolean).join(': ');
  return (
    <BarAction
      label={name()}
      title={t`Space activity`}
      onPress={props.onPress}
      dataSet={{
        component: 'SpaceActivityButton',
        ...props.dataSet,
        open: String(props.activity != null),
        ...(props.activity ? { tone: activityTone(props.activity.event) } : {}),
      }}
    >
      <ActivityIcon size="lg" color="icon" />
      <ActivityTold activity={props.activity} />
    </BarAction>
  );
}

function ActivityTold(props: {
  activity: SpaceUpdate | null | undefined;
}): JSX.Element {
  return (
    <DecisionSubject subject={props.activity}>
      {(activity, current) => (
        <span
          class={styles['activityTold']}
          data-open={String(current())}
          data-tone={activityTone(activity.event)}
          aria-hidden="true"
        >
          <ActivityIcon size="lg" color="icon" />
          <span class={styles['activityText']}>{activity.text}</span>
        </span>
      )}
    </DecisionSubject>
  );
}

function ActivityButton(props: SpaceBarProps): JSX.Element {
  const mode = useLayoutMode();
  return (
    <Show when={props.onActivity} keyed>
      {(press) => {
        const face: ActivityFaceProps = {
          get activity() {
            return props.activity;
          },
          get dataSet() {
            return spaceDataSet(
              { action: 'activity' },
              props.testIds?.activity
            );
          },
          onPress: press,
        };
        return (
          <span class={styles['activityPlace']}>
            <Show
              when={mode() === 'wide'}
              fallback={<CompactActivityButton {...face} />}
            >
              <WideActivityButton {...face} />
              <ActivityTold activity={props.activity} />
            </Show>
            <VisuallyHidden role="status" aria-live="polite">
              {props.activity?.text}
            </VisuallyHidden>
          </span>
        );
      }}
    </Show>
  );
}

function SpaceTools(
  props: SpaceBarProps & { following: boolean }
): JSX.Element {
  const { t } = useLingui();
  const session = useSpaceSessionStatus();
  return (
    <div class={styles['spaceBarTools']} data-space-row="tools">
      <BarButton
        action="settings"
        label={t`Space settings`}
        shortLabel={t`Settings`}
        icon={SettingsIcon}
        onPress={props.onSettings}
        disabled={props.following}
        testId={props.testIds?.settings}
      />
      <SpacePresence
        people={props.people ?? []}
        onPress={props.onMembers}
        testId={props.testIds?.people}
        fallback={
          <BarButton
            action="people"
            label={t`People in this space`}
            shortLabel={t`People`}
            icon={UsersIcon}
            onPress={props.onMembers}
            testId={props.testIds?.people}
          />
        }
      />
      <ActivityButton {...props} />
      <BarButton
        action="minimize"
        label={t`Minimize space`}
        shortLabel={t`Minimize`}
        icon={Minimize2Icon}
        onPress={props.onMinimize}
        testId={props.testIds?.minimize}
      />
      <BarButton
        action="leave"
        label={t`Leave space`}
        shortLabel={t`Leave`}
        icon={LogOutIcon}
        destructive
        onPress={props.onStop ? undefined : props.onLeave}
        disabled={props.following && !session?.paused}
        testId={props.testIds?.leave}
      />
      <BarButton
        action="end"
        label={t`Stop space`}
        shortLabel={t`Stop`}
        icon={PowerIcon}
        destructive
        onPress={props.onStop}
        disabled={props.following}
        testId={props.testIds?.stop}
      />
    </div>
  );
}

function Where(props: SpaceBarProps): JSX.Element {
  const title = () => props.title ?? props.spaceName;
  const sameName = () => title() === props.spaceName;
  const titleText = () => (
    <span data-testid={sameName() ? props.testIds?.name : undefined}>
      {title()}
    </span>
  );
  return (
    <div class={styles['spaceBarWhere']}>
      <Show
        when={props.nameAs === 'context'}
        fallback={
          <h1
            class="text textHeading truncate"
            data-testid={props.testIds?.title}
          >
            {titleText()}
          </h1>
        }
      >
        <p class="text textHeading truncate" data-testid={props.testIds?.title}>
          {titleText()}
        </p>
      </Show>
      <Show when={props.spaceName && !sameName()}>
        <p class="text textCaption truncate" data-testid={props.testIds?.name}>
          {props.spaceName}
        </p>
      </Show>
    </div>
  );
}

/**
 * `SpaceBar` -- an open space's bar. It replaces the `AppBar` while the
 * space is open (the two never stack, so the board keeps its height): back
 * and its notifications bell (an invitation is never invisible mid-game),
 * the app's status after them so its reserved slot never opens a gap between
 * the two, then People, Settings, Minimize and Stop (or Leave). The current destination is kept for
 * assistive technology without moving any controls as screens change.
 */
export function SpaceBar(props: SpaceBarProps): JSX.Element {
  const { t } = useLingui();
  const session = useSpaceSessionStatus();
  const mode = useLayoutMode();
  const globalStatus = useAppFrameGlobalStatus();
  const notifications = useAppFrameNotifications();
  return (
    <div class={styles['spaceBarFrame']}>
      <Bar
        as="header"
        dataSet={{ component: 'SpaceBar', 'space-row': 'actions' }}
      >
        <div class={styles['spaceBarContext']}>
          <BarButton
            action="back"
            cue="back"
            label={props.backLabel ?? t`Back to spaces`}
            shortLabel={t`Back`}
            icon={ChevronLeftIcon}
            onPress={() => props.onBack()}
            disabled={props.backDisabled}
            testId={props.testIds?.back}
          />
          <Where {...props} />
          {notifications()}
          {globalStatus()}
          {session?.toolbar}
          <Show when={session?.readOnly && mode() === 'wide'}>
            <div class={styles['barViewActions']}>
              <BoardViewActions canFlip focus size="sm" />
            </div>
          </Show>
        </div>
        <Show when={session?.following ? 'following' : 'controlling'} keyed>
          {(mode) => <SpaceTools {...props} following={mode === 'following'} />}
        </Show>
      </Bar>
    </div>
  );
}
