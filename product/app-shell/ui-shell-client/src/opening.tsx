import { deferredModule } from '@platform/async-client/deferred-component';
import type { Timers } from '@platform/clock-shared/types';
import {
  type RewardProvider,
  RewardProviderRoot,
} from '@platform/device-client/solid';
import type { IconComponent } from '@platform/ui-client/create-icon';
import { HouseIcon } from '@platform/ui-client/icons-opening';
import {
  GamesArt,
  GameTableArt,
  NotificationsArt,
  ProfileArt,
  SearchArt,
} from '@platform/ui-client/illustration-nav';
import {
  type DrawOpeningPart,
  OpeningDirectory,
  type OpeningTopic,
} from '@platform/ui-client/opening-directory';
import {
  type AnimationFramePort,
  createRevealGate,
  type Opening,
  OpeningContext,
} from '@platform/ui-client/render-application';
import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import { finishOpeningAfterFonts } from '@platform/ui-shared/fonts';
import type { JSX } from '@solidjs/web';
import type { ParentProps } from 'solid-js';
import {
  createMemo,
  createSignal,
  onCleanup,
  onSettled,
  Show,
  untrack,
  useContext,
} from 'solid-js';

const PASS_THROUGH_OPENING: Opening = {
  queryTimers: () => null,
  ready: () => undefined,
  quietActivity: () => false,
  afterReveal: (callback) => callback(),
  stage: (run) => run(),
};

type Startup = Pick<Opening, 'afterReveal' | 'quietActivity' | 'queryTimers'>;
export const useBrowserOpening = (): Startup | null =>
  useContext(OpeningContext);
const useTransition = (): Opening =>
  useContext(OpeningContext) ?? PASS_THROUGH_OPENING;

export const useOpening = (): Startup => useTransition();

function createShellReveal(
  root: HTMLElement,
  shell: HTMLElement,
  timers: Timers
) {
  let opening: HTMLElement | null = shell;
  const window = root.ownerDocument.defaultView;
  const interactions = new AbortController();
  const revealed: (() => void)[] = [];
  onCleanup(() => interactions.abort());
  const resumeActivity = (): void => interactions.abort();
  return {
    isOpen: (): boolean => opening !== null,
    quietActivity: (): boolean => !interactions.signal.aborted,
    reveal: (): void => {
      if (opening === null) return;
      opening.remove();
      opening = null;
      const options = { capture: true, signal: interactions.signal };
      root.addEventListener('click', resumeActivity, options);
      root.addEventListener('keydown', resumeActivity, options);
      window?.addEventListener('popstate', resumeActivity, options);
      for (const callback of revealed.splice(0)) timers.setTimeout(callback, 0);
    },
    afterReveal: (callback: () => void): void => {
      if (opening === null) callback();
      else revealed.push(callback);
    },
  };
}

function requestAfterFonts(
  root: HTMLElement,
  timers: Timers,
  request: () => void
): () => void {
  let stop: (() => void) | undefined;
  const check = timers.setTimeout(() => {
    stop = finishOpeningAfterFonts({
      fonts: root.ownerDocument.fonts,
      timers,
      finish: request,
    });
  }, 0);
  return () => {
    timers.clearTimeout(check);
    stop?.();
  };
}

/** Coordinate application readiness with the browser's startup document and clock. */
export function BrowserOpening(props: {
  readonly root: HTMLElement;
  readonly timers: Timers;
  readonly frames: AnimationFramePort;
  readonly pressReleased?: (() => Promise<void>) | undefined;
  readonly children: JSX.Element;
}): JSX.Element {
  const root = untrack(() => props.root);
  const timers = untrack(() => props.timers);
  const shell = root.ownerDocument.querySelector<HTMLElement>(
    '[data-startup-shell], [data-fresh-landing-shell]'
  );
  if (shell === null) return props.children;
  const { isOpen, quietActivity, reveal, afterReveal } = createShellReveal(
    root,
    shell,
    timers
  );
  const pressReleased = untrack(() => props.pressReleased);
  const gate = createRevealGate(
    timers,
    untrack(() => props.frames),
    pressReleased === undefined
      ? reveal
      : () => void pressReleased().then(reveal)
  );
  return (
    <OpeningContext
      value={{
        queryTimers: () => (isOpen() ? timers : null),
        ready: () =>
          isOpen() ? requestAfterFonts(root, timers, gate.request) : undefined,
        quietActivity,
        afterReveal,
        stage: gate.stage,
        step: gate.step,
      }}
    >
      {props.children}
    </OpeningContext>
  );
}

const HANDOVER_LIMIT_MS = 4_000;

/** Mount the application, behind the first screen if there is one, and report once when it is complete. */
export function OpeningHandover(props: {
  readonly behind: boolean;
  readonly timers: Timers;
  readonly frames: AnimationFramePort;
  readonly onComplete: () => void;
  readonly children: JSX.Element;
}): JSX.Element {
  const outer = useTransition();
  if (!untrack(() => props.behind)) {
    props.onComplete();
    return props.children;
  }
  const timers = untrack(() => props.timers);
  let open = true;
  const close = (): void => {
    open = false;
    timers.clearTimeout(limit);
  };
  const complete = (): void => {
    if (!open) return;
    close();
    props.onComplete();
  };
  const gate = createRevealGate(
    timers,
    untrack(() => props.frames),
    complete
  );
  const limit = timers.setTimeout(complete, HANDOVER_LIMIT_MS);
  onCleanup(close);
  const ready = (): (() => void) => {
    const stopOuter = outer.ready();
    const due = timers.setTimeout(gate.request, 0);
    return () => {
      stopOuter?.();
      timers.clearTimeout(due);
    };
  };
  return (
    <OpeningContext
      value={{ ...outer, ready, stage: gate.stage, step: gate.step }}
    >
      {props.children}
    </OpeningContext>
  );
}

/** Signal readiness when the initial content has settled. */
export function OpeningContent(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const opening = useTransition();
  onSettled(opening.ready);
  return <>{props.children}</>;
}

/** Keep the startup experience available until the application can take over. */
export function OpeningStage(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const opening = useTransition();
  if (opening.queryTimers() === null) return props.children;
  const [due, setDue] = createSignal(false);
  opening.stage(() => setDue(true));
  return <Show when={due()}>{props.children}</Show>;
}

export function OpeningStep(props: {
  readonly afterReveal?: boolean;
  readonly children: JSX.Element;
}): JSX.Element {
  const opening = useTransition();
  const timers = opening.queryTimers();
  if (
    timers === null &&
    (!untrack(() => props.afterReveal) || opening.step === undefined)
  )
    return props.children;
  const [due, setDue] = createSignal(false);
  let alive = true;
  onCleanup(() => {
    alive = false;
  });
  const advance = (): void => {
    if (alive) setDue(true);
  };
  if (opening.step !== undefined) opening.step(advance);
  else timers?.setTimeout(advance, 0);
  return <Show when={due()}>{props.children}</Show>;
}

type AfterRevealScheduleOptions = {
  readonly opening: {
    readonly afterReveal: (callback: () => void) => void;
  } | null;
  readonly timers: Timers;
  readonly fn: () => void;
  readonly delayMs: number;
  readonly immediateEvent?: string | undefined;
};

function listenEvent(
  eventName: string,
  handler: () => void,
  options: AddEventListenerOptions
): void {
  if (typeof window !== 'undefined') {
    window.addEventListener(eventName, handler, options);
  }
  if (typeof document !== 'undefined') {
    document.addEventListener(eventName, handler, options);
  }
}

function scheduleAfterRevealOrInteraction(
  options: AfterRevealScheduleOptions
): () => void {
  let cancelled = false;
  let armed = false;
  let timerId: unknown;
  const interactions = new AbortController();
  const clear = (): void => {
    if (armed) options.timers.clearTimeout(timerId);
    armed = false;
    interactions.abort();
  };
  const cancel = (): void => {
    if (cancelled) return;
    cancelled = true;
    clear();
  };
  const finish = (): void => {
    if (cancelled) return;
    cancelled = true;
    clear();
    options.fn();
  };
  const listenerOpts = {
    capture: true,
    passive: true,
    signal: interactions.signal,
  };
  if (options.immediateEvent !== undefined) {
    listenEvent(options.immediateEvent, finish, listenerOpts);
  }
  const arm = (): void => {
    if (cancelled) return;
    if (typeof window !== 'undefined') {
      window.addEventListener('pointerdown', finish, listenerOpts);
      window.addEventListener('click', finish, listenerOpts);
      window.addEventListener('keydown', finish, listenerOpts);
    }
    timerId = options.timers.setTimeout(finish, options.delayMs);
    armed = true;
  };
  if (options.opening) options.opening.afterReveal(arm);
  else arm();
  return cancel;
}

export type AfterRevealProps = {
  readonly timers: Timers;
  readonly delayMs: number;
  readonly immediateEvent?: string | undefined;
  readonly onDue: () => void;
};

export function AfterReveal(props: AfterRevealProps): JSX.Element {
  const opening = useContext(OpeningContext);
  const cancel = scheduleAfterRevealOrInteraction({
    opening,
    timers: props.timers,
    fn: () => props.onDue(),
    delayMs: props.delayMs,
    ...(props.immediateEvent === undefined
      ? {}
      : { immediateEvent: props.immediateEvent }),
  });
  onCleanup(cancel);
  return null;
}

export type { OpeningTopic };

type OpeningDestination =
  | 'home'
  | 'spaces'
  | 'profile'
  | 'search'
  | { readonly inbox: () => () => number };

export type OpeningRoute = {
  readonly name: string;
  readonly label: string;
  readonly destination: OpeningDestination;
  readonly testID: string;
};

export type OpeningWorkspaceProps<T extends OpeningRoute = OpeningRoute> = {
  readonly product: string;
  readonly mark?: string | undefined;
  readonly navLabel: string;
  readonly breadcrumbLabel: string;
  readonly title: JSX.Element;
  readonly actionLabel: string;
  readonly actionTestId?: string | undefined;
  readonly onAction: () => void;
  readonly topicsLabel: string;
  readonly topics: readonly OpeningTopic[];
  readonly currentTopic: string;
  readonly activeTopic?: string | undefined;
  readonly onSelectTopic: (value: string) => void;
  readonly emptyTitle: JSX.Element;
  readonly emptyBody: JSX.Element;
  readonly listReadyTestId?: string | undefined;
  readonly routes: readonly T[];
  readonly currentRoute: (route: T) => boolean;
  readonly onSelectRoute: (route: T) => void;
  readonly account?: JSX.Element | undefined;
  readonly drawPart?: DrawOpeningPart | undefined;
};

function openingNavArt(place: OpeningDestination): IconComponent {
  switch (place) {
    case 'home':
      return HouseIcon;
    case 'spaces':
      return GamesArt;
    case 'profile':
      return ProfileArt;
    case 'search':
      return SearchArt;
    default:
      return NotificationsArt;
  }
}

function buildNavItem<T extends OpeningRoute>(
  route: T,
  currentRoute: (route: T) => boolean,
  onSelectRoute: (route: T) => void
) {
  return {
    id: route.name,
    label: route.label,
    icon: openingNavArt(route.destination),
    get active() {
      return currentRoute(route);
    },
    onClick: () => onSelectRoute(route),
    dataSet: { testid: route.testID } satisfies ComponentDataSet,
  };
}

function buildTabItem<T extends OpeningRoute>(
  route: T,
  currentRoute: (route: T) => boolean,
  onSelectRoute: (route: T) => void
) {
  return {
    id: route.name,
    label: route.label,
    icon: openingNavArt(route.destination),
    get current() {
      return currentRoute(route);
    },
    onPress: () => onSelectRoute(route),
    dataSet: {
      component: 'AppTabButton',
      testid: route.testID,
    } satisfies ComponentDataSet,
  };
}

/** Lightweight opening workspace bridging product copy and routes to the cold directory shell. */
export function OpeningWorkspace<T extends OpeningRoute>(
  props: OpeningWorkspaceProps<T>
): JSX.Element {
  const navItems = createMemo(() =>
    props.routes.map((route) =>
      buildNavItem(route, props.currentRoute, props.onSelectRoute)
    )
  );
  const tabItems = createMemo(() =>
    props.routes.map((route) =>
      buildTabItem(route, props.currentRoute, props.onSelectRoute)
    )
  );
  return (
    <OpeningDirectory
      product={props.product}
      mark={props.mark}
      navLabel={props.navLabel}
      breadcrumbLabel={props.breadcrumbLabel}
      title={props.title}
      actionLabel={props.actionLabel}
      actionTestId={props.actionTestId}
      onAction={props.onAction}
      topicsLabel={props.topicsLabel}
      topics={props.topics}
      currentTopic={props.currentTopic}
      activeTopic={props.activeTopic}
      onSelectTopic={props.onSelectTopic}
      emptyIcon={GameTableArt}
      emptyTitle={props.emptyTitle}
      emptyBody={props.emptyBody}
      listReadyTestId={props.listReadyTestId}
      navItems={navItems()}
      tabItems={tabItems()}
      account={props.account}
      drawPart={props.drawPart}
    />
  );
}

const webPlayer = deferredModule(
  () => import('@platform/device-client/wall-h5-reward')
);

function browserRewards(): RewardProvider {
  let player: RewardProvider | undefined;
  return {
    platform: 'web',
    async play(placement, ticket) {
      const { webRewards } = await webPlayer.load();
      player ??= webRewards(() => document.createElement('script'));
      return player.play(placement, ticket);
    },
  };
}

export function ApplicationRewards(
  props: ParentProps<{
    readonly platform:
      | { readonly rewards: RewardProvider | undefined }
      | undefined;
  }>
) {
  const player = props.platform ? props.platform.rewards : browserRewards();
  return (
    <RewardProviderRoot value={player}>{props.children}</RewardProviderRoot>
  );
}
