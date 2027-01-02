import { deferredComponent } from '@platform/async-client/deferred-component';
import { useShownChoice } from '@platform/clock-client/shown-choice';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { Bar } from '@platform/ui-client/app-bar';
import {
  useAppFrameGlobalStatus,
  useAppFrameNotifications,
} from '@platform/ui-client/app-frame-chrome';
import { BadgedIcon } from '@platform/ui-client/badged-icon';
import { Button } from '@platform/ui-client/button';
import type { IconComponent } from '@platform/ui-client/create-icon';
import { FullscreenModalScreen } from '@platform/ui-client/fullscreen-modal-screen';
import { IconButton } from '@platform/ui-client/icon-button';
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  EyeIcon,
  Minimize2Icon,
  SettingsIcon,
  UsersIcon,
} from '@platform/ui-client/icons';
import { useWithinMain } from '@platform/ui-client/landmarks';
import type { UiCueChoice } from '@platform/ui-client/theme-context';
import { ToastStack } from '@platform/ui-client/toast-stack';
import { Tooltip } from '@platform/ui-client/tooltip';
import { useLayoutMode } from '@platform/ui-client/use-layout-mode';
import { VisuallyHidden } from '@platform/ui-client/visually-hidden';
import {
  SessionState,
  type SpaceSessionStatus,
  useSpaceSessionStatus,
} from '@platform/ui-semantic-client/semantic-session';
import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import { OwnReview, ReplayHost } from '@product/game-ui-client/game-watching';
import type { JSX } from '@solidjs/web';
import { createMemo, Show, useContext } from 'solid-js';
import {
  BoardView,
  BoardViewActions,
  createBoardView,
  createStageClaims,
  LiveBoards,
  useBoardView,
} from '../space-in-game-template/space-action-bar';
import type { SpacePersonCapability } from '../space-person-actions';
import { type SpaceUpdate, spaceDataSet } from '../space-types';
import styles from './space-shell.module.css';
import { createSpectatorBarPlace } from './spectator-bar-place';

const GameCommandBar = deferredComponent(
  () => import('@product/game-ui-client/game-action-bar'),
  'GameCommandBar',
  { fallback: () => null }
);

function useOnlyWatching(session: SpaceSessionStatus | null) {
  const view = useBoardView();
  return () => session?.readOnly === true && !view?.reviewing();
}

/** Whether the stage is blocked for a read-only viewer: its controls are suspended while the board stays visible. */
export function useStageBlocked(session: SpaceSessionStatus | null) {
  const live = useContext(LiveBoards);
  const replays = useContext(ReplayHost);
  const watching = useOnlyWatching(session);
  return () =>
    watching() &&
    !replays?.active() &&
    !(session?.liveReadOnly === false && live?.active());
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
          <OwnReview value={view.review}>
            <BoardView value={view}>{props.children}</BoardView>
          </OwnReview>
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
  /**
   * `true` (default): the shell wraps the stage in a `fieldset` that is
   * disabled while the stage is blocked. `false`: the template blocks its
   * own controls instead, so a scrollable stage element (the game board)
   * can stay outside a disabled fieldset and remain keyboard-focusable.
   */
  blockStage?: boolean | undefined;
  dataSet?: ComponentDataSet | undefined;
};

function SpaceStage(props: {
  readonly shell: SpaceShellProps;
  readonly nested: boolean;
  readonly blocked: boolean;
  readonly readOnly: boolean;
}): JSX.Element {
  const stageScrolls = (): boolean =>
    (props.shell.stage ?? 'scroll') === 'scroll';
  return (
    <div
      role={props.nested ? 'region' : 'main'}
      aria-label={
        props.nested ? (props.shell.title ?? props.shell.spaceName) : undefined
      }
      class={`${styles['stage']} flex-1`}
      data-space-row="stage"
      data-settles="together"
      data-scroll={props.shell.stage ?? 'scroll'}
      {...((props.readOnly || !props.shell.onStop) && stageScrolls()
        ? { tabindex: 0 }
        : {})}
    >
      {props.shell.blockStage === false ? (
        props.shell.children
      ) : (
        <fieldset disabled={props.blocked} class={styles['controls']}>
          {props.shell.children}
        </fieldset>
      )}
    </div>
  );
}

function SpaceSessionToasts(props: {
  readonly session: SpaceSessionStatus | null | undefined;
  readonly floats: () => boolean;
  readonly atHead: () => boolean;
  readonly notice: JSX.Element | undefined;
}): JSX.Element {
  return (
    <>
      <ToastStack
        persistent
        placement="above-commands"
        dataSet={{ component: 'SpaceSessionBanner' }}
      >
        <Show when={props.floats()}>{props.session?.toolbar}</Show>
      </ToastStack>
      <ToastStack
        persistent={props.session?.readOnly === true}
        placement={props.atHead() ? 'top' : 'above-commands'}
        reserve={props.atHead()}
        dataSet={{ component: 'SpaceSessionNotice' }}
      >
        {props.session?.content}
      </ToastStack>
      <ToastStack dataSet={{ component: 'SpaceNotice' }}>
        {props.notice}
      </ToastStack>
    </>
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
  const watching = useOnlyWatching(session);
  const banner = () => session?.following === true && !session.paused;
  const place = createSpectatorBarPlace(banner);
  const initialNotice = createMemo(
    (held: boolean | undefined) =>
      held !== false && session?.transientNotice === false && !session.paused
  );
  const atHead = () =>
    !session?.transientNotice && (initialNotice() || session?.paused === true);
  return (
    <FullscreenModalScreen
      class={styles['shell']}
      dismissEnabled={props.backDisabled !== true}
      dragHandleSelector='[data-component="SpaceBar"]'
      allowScrollTopDismiss={(props.stage ?? 'scroll') === 'scroll'}
      onDismiss={() => (props.onMinimize ?? props.onBack)()}
      onPointerUp={place.settle}
      extraAttrs={{
        'data-space-session': session ? '' : undefined,
        'data-layout': mode(),
      }}
      dataSet={{ component: 'SpaceShell', ...props.dataSet }}
    >
      <SpaceBar {...props} banner={banner()} bannerInBar={place.inBar()} />
      <SpaceSessionToasts
        session={session}
        floats={place.floats}
        atHead={atHead}
        notice={props.notice}
      />
      <SpaceStage
        shell={props}
        nested={nested}
        blocked={blocked()}
        readOnly={session?.readOnly === true}
      />
      <Show when={watching() && mode() !== 'wide'}>
        <div class={styles['viewActions']} data-view-actions>
          <GameCommandBar>
            <BoardViewActions canFlip focus moves />
          </GameCommandBar>
        </div>
      </Show>
    </FullscreenModalScreen>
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
  /** Short visible destination shown beside the left arrow (e.g. `Spaces`, `Chess`). */
  backTarget?: string | undefined;
  /**
   * Back is out of reach: a person following another device cannot move
   * the room, so its Back is shown disabled instead of doing nothing.
   */
  backDisabled?: boolean | undefined;
  onMembers?: (() => void) | undefined;
  /** How many people are in the space now; People shows it. */
  presentCount?: number | undefined;
  peopleChange?: { text: string } | undefined;
  /**
   * The host is here alone: People reads as an invitation, in the same place
   * and as wide as before. Unset where nobody can be invited.
   */
  inviting?: boolean | undefined;
  onActivity?: (() => void) | undefined;
  activity?: SpaceUpdate | null | undefined;
  onSettings?: (() => void) | undefined;
  /** A guest's way out (hosted inside Space Settings). */
  onLeave?: (() => void) | undefined;
  /** Host stop action (hosted inside Space Settings). */
  onStop?: (() => void) | undefined;
  /**
   * Space membership permissions are still loading.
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
  banner: boolean;
  bannerInBar: boolean;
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
      tooltip={props.action === 'people' ? 'none' : 'default'}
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

function resolveBackTarget(
  backTarget: string | undefined,
  backLabel: string | undefined,
  fallback: string
): string {
  if (backTarget !== undefined && backTarget.trim().length > 0) {
    return backTarget;
  }
  if (backLabel !== undefined && backLabel.trim().length > 0) {
    return backLabel.replace(/^Back to\s+/i, '').trim() || fallback;
  }
  return fallback;
}

function BackBarButton(props: {
  readonly label: string;
  readonly target: string;
  readonly disabled?: boolean | undefined;
  readonly testId?: string | undefined;
  readonly onPress: () => void;
}): JSX.Element {
  const { opening, openAfterShowing } = useShownChoice();
  return (
    <span class={styles['backButton']}>
      <Button
        title={<span class={styles['backButtonLabel']}>{props.target}</span>}
        aria-label={props.label}
        size="sm"
        icon={ArrowLeftIcon}
        intent="neutral"
        variant="ghost"
        cue="back"
        onClick={() => openAfterShowing('back', props.onPress)}
        pressed={opening() !== undefined}
        disabled={props.disabled}
        dataSet={spaceDataSet({ action: 'back' }, props.testId)}
      />
    </span>
  );
}

function ControlToggleTool(): JSX.Element {
  const { t } = useLingui();
  const session = useSpaceSessionStatus();
  const toggle = () => session?.controlToggle;
  return (
    <Show when={toggle()} keyed>
      {(item) => (
        <BarButton
          action="control"
          label={
            item.spectating
              ? t`Take control on this device`
              : t`Release control and spectate`
          }
          shortLabel={
            item.pending
              ? item.spectating
                ? t`Switching…`
                : t`Releasing…`
              : item.spectating
                ? t`Take control`
                : t`Spectate`
          }
          icon={EyeIcon}
          disabled={item.pending}
          onPress={item.onToggle}
          testId={
            item.spectating ? 'space-control-toggle' : 'space-release-control'
          }
        />
      )}
    </Show>
  );
}

function SpaceTools(props: SpaceBarProps): JSX.Element {
  const { t } = useLingui();
  const notifications = useAppFrameNotifications();
  const people = (): string =>
    props.presentCount === undefined || props.presentCount < 1
      ? t`People in this space`
      : t`People, ${props.presentCount} in this space`;
  return (
    <div class={styles['spaceBarTools']} data-space-row="tools">
      <ControlToggleTool />
      {notifications()}
      <Show when={props.onMembers}>
        <Tooltip
          placement="bottom"
          label={people()}
          callout={props.peopleChange}
        >
          <BarButton
            action="people"
            label={people()}
            shortLabel={t`People`}
            icon={UsersIcon}
            count={props.presentCount}
            onPress={props.onMembers}
            testId={props.testIds?.people}
          />
        </Tooltip>
      </Show>
      <VisuallyHidden role="status" aria-live="polite">
        {props.activity?.text}
      </VisuallyHidden>
      <BarButton
        action="settings"
        label={t`Space settings`}
        shortLabel={t`Settings`}
        icon={SettingsIcon}
        onPress={props.onSettings}
        testId={props.testIds?.settings}
      />
      <BarButton
        action="minimize"
        label={t`Minimize space`}
        shortLabel={t`Minimize`}
        icon={Minimize2Icon}
        onPress={props.onMinimize}
        testId={props.testIds?.minimize}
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

export function SpectatorBanner(props: {
  readonly pending: boolean;
  readonly released?: boolean | undefined;
  readonly notice: string;
  readonly onTakeControl: () => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <div
      class={styles['spectatorBanner']}
      data-control={props.released ? 'released' : 'following'}
      data-testid="space-device-control-status"
    >
      <span class={styles['spectatorLabel']} role="status">
        <EyeIcon size="sm" />
        {props.released ? t`Control released` : t`Spectating`}
      </span>
      <Show
        when={!props.notice}
        fallback={
          <span
            class={styles['spectatorNotice']}
            role="status"
            data-testid="space-device-notice"
          >
            {props.notice}
          </span>
        }
      >
        <span
          class={styles['spectatorReason']}
          data-testid="space-device-reason"
        >
          {props.released
            ? t`No device is in control.`
            : t`Another device is in control.`}
        </span>
      </Show>
      <Button
        size="sm"
        variant="ghost"
        title={
          props.pending
            ? t`Switching…`
            : props.released
              ? t`Take control`
              : t`Take over`
        }
        aria-label={props.pending ? t`Switching…` : t`Take over on this device`}
        endIcon={<ArrowRightIcon size="sm" />}
        disabled={props.pending}
        onClick={props.onTakeControl}
        dataSet={{ testid: 'space-use-this-device' }}
      />
    </div>
  );
}

function SpaceBar(props: SpaceBarProps): JSX.Element {
  const { t } = useLingui();
  const session = useSpaceSessionStatus();
  const mode = useLayoutMode();
  const globalStatus = useAppFrameGlobalStatus();
  const watching = useOnlyWatching(session);
  const backTarget = () =>
    resolveBackTarget(props.backTarget, props.backLabel, t`Spaces`);
  return (
    <Bar
      as="header"
      frame="responsive"
      frameClass={styles['spaceBarFrame']}
      dataSet={{ component: 'SpaceBar', 'space-row': 'actions' }}
    >
      <Show when={props.bannerInBar}>{session?.toolbar}</Show>
      <div class={styles['spaceBarContext']}>
        <BackBarButton
          label={props.backLabel ?? t`Back to spaces`}
          target={backTarget()}
          onPress={() => props.onBack()}
          disabled={props.backDisabled}
          testId={props.testIds?.back}
        />
        <span class={styles['statusPlace']} data-space-status="">
          {globalStatus()}
        </span>
        <Where {...props} />
        <span
          class={styles['sessionStatus']}
          data-has-session={session === null ? undefined : 'true'}
        >
          <Show when={!props.banner}>{session?.toolbar}</Show>
        </span>
        <Show when={watching() && mode() === 'wide'}>
          <div class={styles['barViewActions']}>
            <BoardViewActions canFlip focus moves size="sm" />
          </div>
        </Show>
      </div>
      <SpaceTools {...props} />
    </Bar>
  );
}
