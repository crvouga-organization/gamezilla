import { useShownChoice } from '@pkgs/clock-client-ts/solid';
import { GameCommandBar } from '@pkgs/game-ui-client-ts/game-action-bar';
import { ReplayHost } from '@pkgs/game-ui-client-ts/game-screen';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Bar } from '@pkgs/ui-root-client-ts/app-bar';
import {
  useAppFrameGlobalStatus,
  useAppFrameNotifications,
} from '@pkgs/ui-root-client-ts/app-frame-chrome';
import { BadgedIcon } from '@pkgs/ui-root-client-ts/badged-icon';
import { Button } from '@pkgs/ui-root-client-ts/button';
import type { IconComponent } from '@pkgs/ui-root-client-ts/create-icon';
import { IconButton } from '@pkgs/ui-root-client-ts/icon-button';
import {
  ActivityIcon,
  ChevronLeftIcon,
  LogOutIcon,
  Minimize2Icon,
  PowerIcon,
  SettingsIcon,
  UserPlusIcon,
  UsersIcon,
} from '@pkgs/ui-root-client-ts/icons';
import { useWithinMain } from '@pkgs/ui-root-client-ts/landmarks';
import {
  PullToRefreshIndicator,
  pullToRefreshStyles,
  type ScreenRefreshHandler,
  usePullToRefresh,
  useScreenRefresh,
} from '@pkgs/ui-root-client-ts/pull-to-refresh';
import {
  type UiCueChoice,
  useUiCue,
} from '@pkgs/ui-root-client-ts/theme-context';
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
import { createMemo, Show, useContext } from 'solid-js';
import {
  BoardView,
  BoardViewActions,
  createBoardView,
  createStageClaims,
  LiveBoards,
} from '../space-in-game-template/space-action-bar';
import type { SpacePersonCapability } from '../space-person-actions';
import { activityTone, type SpaceUpdate, spaceDataSet } from '../space-types';
import styles from './space-shell.module.css';

function useStageBlocked(session: SpaceSessionStatus | null) {
  const live = useContext(LiveBoards);
  const replays = useContext(ReplayHost);
  return () =>
    session?.readOnly === true &&
    !replays?.active() &&
    !(session.liveReadOnly === false && live?.active());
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
  /** Override pull-to-refresh for scrollable stages, or pass `false` to disable. */
  onRefresh?: ScreenRefreshHandler | false | undefined;
  dataSet?: ComponentDataSet | undefined;
};

function SpaceStage(props: {
  readonly shell: SpaceShellProps;
  readonly nested: boolean;
  readonly blocked: boolean;
  readonly readOnly: boolean;
}): JSX.Element {
  const screenRefresh = useScreenRefresh();
  const stageScrolls = (): boolean =>
    (props.shell.stage ?? 'scroll') === 'scroll';
  const refreshHandler = (): ScreenRefreshHandler | undefined =>
    props.shell.onRefresh === false
      ? undefined
      : (props.shell.onRefresh ?? screenRefresh());
  const pull = usePullToRefresh({
    onRefresh: refreshHandler,
    enabled: stageScrolls,
  });
  return (
    <div
      ref={pull.ref}
      role={props.nested ? 'region' : 'main'}
      aria-label={
        props.nested ? (props.shell.title ?? props.shell.spaceName) : undefined
      }
      class={`${styles['stage']} flex-1`}
      data-space-row="stage"
      data-settles="together"
      data-scroll={props.shell.stage ?? 'scroll'}
      {...pull.hostAttrs()}
      {...(props.readOnly && stageScrolls() ? { tabindex: 0 } : {})}
    >
      <PullToRefreshIndicator
        phase={pull.phase()}
        distance={pull.distance()}
        progress={pull.progress()}
        armed={pull.armed()}
      />
      <fieldset disabled={props.blocked} class={styles['controls']}>
        <div
          class={[
            styles['stageContent'],
            { [pullToRefreshStyles['content'] ?? '']: pull.visible() },
          ]}
          style={pull.contentStyle()}
          {...pull.contentAttrs()}
        >
          {props.shell.children}
        </div>
      </fieldset>
    </div>
  );
}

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
  const initialNotice = createMemo(
    (held: boolean | undefined) =>
      held !== false && session?.transientNotice === false && !session.paused
  );
  const atHead = () =>
    !session?.transientNotice && (initialNotice() || session?.paused === true);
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
      <SpaceStage
        shell={props}
        nested={nested}
        blocked={blocked()}
        readOnly={session?.readOnly === true}
      />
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
  onMembers?: (() => void) | undefined;
  /** How many people are in the space now; People shows it. */
  presentCount?: number | undefined;
  /**
   * The host is here alone: People reads as an invitation, in the same place
   * and as wide as before. Unset where nobody can be invited.
   */
  inviting?: boolean | undefined;
  onActivity?: (() => void) | undefined;
  activity?: SpaceUpdate | null | undefined;
  onSettings?: (() => void) | undefined;
  /** A guest's way out. Ignored when `onStop` is set: a host stops instead. */
  onLeave?: (() => void) | undefined;
  onStop?: (() => void) | undefined;
  /**
   * Space membership permissions are still loading: hold the end-action slot
   * width so `SpaceTools` and `#space-device-control-status` do not shift once
   * `onStop` or `onLeave` arrives.
   */
  endActionPending?: boolean | undefined;
  onMinimize?: (() => void) | undefined;
  /**
   * Under row 1: a refused change, the host gone offline. Rendered once;
   * nothing shows while it renders nothing.
   */
  notice?: JSX.Element | undefined;
  testIds?: SpaceShellTestIds | undefined;
};

type SpaceBarProps = SpaceShellChrome & {
  /** See `SpaceShellProps.nameAs`. */
  nameAs?: 'heading' | 'context' | undefined;
};

type BarButtonProps = {
  action: string;
  label: string;
  shortLabel: string;
  icon: IconComponent;
  destructive?: boolean;
  count?: number | undefined;
  /** Set, the button holds room for this other wording and shows it when `told`. */
  other?: { readonly label: string; readonly told: boolean } | undefined;
  cue?: UiCueChoice | undefined;
  disabled?: boolean | undefined;
  testId?: string | undefined;
  onPress: (() => void) | undefined;
};

function CompactBarButton(
  props: BarButtonProps & { press: () => void }
): JSX.Element {
  const { opening, openAfterShowing } = useShownChoice();
  return (
    <IconButton
      label={props.label}
      size="lg"
      tooltip="default"
      tooltipPlacement="left"
      cue={
        props.cue ??
        (props.destructive ? 'press-destructive' : 'press-secondary')
      }
      onClick={() => openAfterShowing(props.action, props.press)}
      busy={opening() !== undefined}
      disabled={props.disabled}
      dataSet={spaceDataSet({ action: props.action }, props.testId)}
    >
      <span
        class={props.action === 'people' ? styles['peopleIcon'] : undefined}
      >
        <BadgedIcon badge={props.count} intent="neutral">
          <props.icon
            size="lg"
            color={props.destructive ? 'destructive' : 'icon'}
          />
        </BadgedIcon>
      </span>
    </IconButton>
  );
}

function WideBarButton(
  props: BarButtonProps & { press: () => void }
): JSX.Element {
  const { opening, openAfterShowing } = useShownChoice();
  const words = (): JSX.Element => (
    <>
      {props.shortLabel}
      <Show when={props.action === 'people'}>
        <span class={styles['peopleCount']}>
          {props.count && props.count > 0 ? ` ${props.count}` : ''}
        </span>
      </Show>
    </>
  );
  return (
    <Button
      title={
        <Show when={props.other} fallback={words()}>
          {(other) => (
            <span class={styles['eitherLabel']}>
              <span data-shown={String(!other().told)}>{words()}</span>
              <span data-shown={String(other().told)}>{other().label}</span>
            </span>
          )}
        </Show>
      }
      aria-label={props.label}
      size="sm"
      icon={props.icon}
      intent={props.destructive ? 'danger' : 'neutral'}
      variant="ghost"
      cue={props.cue}
      onClick={() => openAfterShowing(props.action, props.press)}
      pressed={opening() !== undefined}
      disabled={props.disabled}
      dataSet={spaceDataSet({ action: props.action }, props.testId)}
    />
  );
}

function BarButton(props: BarButtonProps): JSX.Element {
  const mode = useLayoutMode();
  return (
    <Show when={props.onPress} keyed>
      {(press) => (
        <Show
          when={mode() === 'wide'}
          fallback={<CompactBarButton {...props} press={press} />}
        >
          <WideBarButton {...props} press={press} />
        </Show>
      )}
    </Show>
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
          data-space-row="told"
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
  const { t } = useLingui();
  const mode = useLayoutMode();
  const label = () => t`Space activity`;
  const dataSet = () =>
    spaceDataSet({ action: 'activity' }, props.testIds?.activity);
  return (
    <Show when={props.onActivity} keyed>
      {(press) => (
        <span class={styles['activityPlace']}>
          <Show
            when={mode() === 'wide'}
            fallback={
              <IconButton
                label={label()}
                aria-label={[label(), props.activity?.text]
                  .filter(Boolean)
                  .join(': ')}
                aria-haspopup="dialog"
                size="lg"
                tooltip="default"
                tooltipPlacement="left"
                onClick={press}
                cue="press-secondary"
                dataSet={{
                  ...dataSet(),
                  open: String(props.activity != null),
                  ...(props.activity
                    ? { tone: activityTone(props.activity.event) }
                    : {}),
                }}
              >
                <ActivityIcon size="lg" color="icon" />
              </IconButton>
            }
          >
            <Button
              title={t`Activity`}
              aria-label={label()}
              size="sm"
              icon={ActivityIcon}
              intent="neutral"
              variant="ghost"
              onClick={press}
              dataSet={dataSet()}
            />
          </Show>
          <ActivityTold activity={props.activity} />
          <VisuallyHidden role="status" aria-live="polite">
            {props.activity?.text}
          </VisuallyHidden>
        </span>
      )}
    </Show>
  );
}

function EndAction(props: SpaceBarProps & { following: boolean }) {
  const { t } = useLingui();
  const session = useSpaceSessionStatus();
  return (
    <Show
      when={props.onStop ?? props.onLeave}
      fallback={
        <Show when={props.endActionPending}>
          <span
            class={styles['endActionReserve']}
            data-space-row="end-reserve"
            aria-hidden="true"
          />
        </Show>
      }
    >
      <span
        class={styles['toolsDivider']}
        data-space-row="divider"
        aria-hidden="true"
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
    </Show>
  );
}

function SpaceTools(
  props: SpaceBarProps & { following: boolean }
): JSX.Element {
  const { t } = useLingui();
  const mode = useLayoutMode();
  const people = (): string => {
    if (props.inviting) return t`Invite people`;
    return props.presentCount === undefined || props.presentCount < 1
      ? t`People in this space`
      : t`People, ${props.presentCount} in this space`;
  };
  return (
    <div class={styles['spaceBarTools']} data-space-row="tools">
      <Show when={mode() === 'wide'}>
        <BarButton
          action="settings"
          label={t`Space settings`}
          shortLabel={t`Settings`}
          icon={SettingsIcon}
          onPress={props.onSettings}
          testId={props.testIds?.settings}
        />
      </Show>
      <BarButton
        action="people"
        label={people()}
        shortLabel={t`People`}
        icon={props.inviting ? UserPlusIcon : UsersIcon}
        count={props.inviting ? undefined : props.presentCount}
        other={
          props.inviting === undefined
            ? undefined
            : { label: t`Invite`, told: props.inviting }
        }
        onPress={props.onMembers}
        testId={props.testIds?.people}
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
      <EndAction {...props} />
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
            class="text textLabel truncate"
            data-testid={props.testIds?.title}
          >
            {titleText()}
          </h1>
        }
      >
        <p class="text textLabel truncate" data-testid={props.testIds?.title}>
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

function SpaceNameSettings(props: SpaceBarProps): JSX.Element {
  const { t } = useLingui();
  const cue = useUiCue();
  const { opening, openAfterShowing } = useShownChoice();
  const name = (): string =>
    props.spaceName ? t`${props.spaceName}, space settings` : t`Space settings`;
  return (
    <div class={styles['place']} data-space-row="place">
      <Show
        when={props.onSettings}
        keyed
        fallback={
          <span class={`${styles['placeName']} text textLabel truncate`}>
            {props.spaceName}
          </span>
        }
      >
        {(press) => (
          <button
            type="button"
            class={styles['placeButton']}
            aria-label={name()}
            title={t`Space settings`}
            aria-busy={opening() === undefined ? undefined : 'true'}
            onClick={() => {
              cue('press-secondary');
              openAfterShowing('settings', press);
            }}
            {...dataAttrs({
              component: 'SpaceNameSettings',
              ...spaceDataSet({ action: 'settings' }, props.testIds?.settings),
            })}
          >
            <span class={`${styles['placeName']} text textLabel truncate`}>
              {props.spaceName}
            </span>
            <Show when={`name:${props.spaceName}`} keyed>
              {(_name) => <SettingsIcon size="sm" color="icon" />}
            </Show>
          </button>
        )}
      </Show>
    </div>
  );
}

function SpaceBar(props: SpaceBarProps): JSX.Element {
  const { t } = useLingui();
  const session = useSpaceSessionStatus();
  const mode = useLayoutMode();
  const globalStatus = useAppFrameGlobalStatus();
  const notifications = useAppFrameNotifications();
  const following = (): boolean => session?.following === true;
  return (
    <Bar
      as="header"
      frame="responsive"
      frameClass={styles['spaceBarFrame']}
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
        {notifications()}
        <span class={styles['statusPlace']} data-space-status="">
          {globalStatus()}
        </span>
        <Where {...props} />
        <Show when={mode() !== 'wide'}>
          <SpaceNameSettings {...props} />
        </Show>
        <span
          class={styles['sessionStatus']}
          data-has-session={session === null ? undefined : 'true'}
        >
          {session?.toolbar}
        </span>
        <Show when={session?.readOnly && mode() === 'wide'}>
          <div class={styles['barViewActions']}>
            <BoardViewActions canFlip focus size="sm" />
          </div>
        </Show>
      </div>
      <Show when={following() ? 'following' : 'controlling'} keyed>
        {(state) => <SpaceTools {...props} following={state === 'following'} />}
      </Show>
    </Bar>
  );
}
