import { deferredModule } from '@pkgs/async-root-client-ts/deferred-component';
import type { Timers } from '@pkgs/clock-shared-ts/types';
import {
  type RewardProvider,
  RewardProviderRoot,
} from '@pkgs/device-client-ts/solid';
import type { IconComponent } from '@pkgs/ui-root-client-ts/create-icon';
import { HouseIcon } from '@pkgs/ui-root-client-ts/icons-opening';
import {
  GamesArt,
  NotificationsArt,
  ProfileArt,
  SearchArt,
} from '@pkgs/ui-root-client-ts/illustration-nav';
import {
  OpeningDirectory,
  type OpeningTopic,
} from '@pkgs/ui-root-client-ts/opening-directory';
import {
  type Opening,
  OpeningContext,
} from '@pkgs/ui-root-client-ts/render-application';
import type { ComponentDataSet } from '@pkgs/ui-root-shared-ts/component-id';
import { finishOpeningAfterFonts } from '@pkgs/ui-root-shared-ts/fonts';
import type { JSX } from '@solidjs/web';
import type { ParentProps } from 'solid-js';
import {
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
  onSettled,
  Show,
  untrack,
  useContext,
} from 'solid-js';

type AnimationFramePort = {
  readonly request: (callback: (timestampMs: number) => void) => number;
};
const PAINT_FALLBACK_MS = 50;

export function afterFirstRender(
  timers: Timers,
  frames: AnimationFramePort
): Promise<void> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (): void => {
      if (done) return;
      done = true;
      timers.setTimeout(resolve, 0);
    };
    frames.request(finish);
    timers.setTimeout(finish, PAINT_FALLBACK_MS);
  });
}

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

function createRevealGate(
  timers: Timers,
  frames: AnimationFramePort,
  reveal: () => void
): {
  readonly request: () => void;
  readonly stage: (run: () => void) => void;
  readonly step: (run: () => void) => void;
} {
  let waiting = 0;
  let requested = false;
  const finish = (run: () => void): void => {
    waiting -= 1;
    run();
    if (waiting === 0 && requested) timers.setTimeout(request, 0);
  };
  const request = (): void => {
    requested = true;
    if (waiting === 0) reveal();
  };
  const stage = (run: () => void): void => {
    waiting += 1;
    void afterFirstRender(timers, frames).then(() => finish(run));
  };
  let lastStep = Promise.resolve();
  const step = (run: () => void): void => {
    waiting += 1;
    lastStep = lastStep
      .then(() => afterFirstRender(timers, frames))
      .then(() => finish(run));
  };
  return { request, stage, step };
}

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

type BrowserOpeningProps = {
  readonly root: HTMLElement;
  readonly timers: Timers;
  readonly frames: AnimationFramePort;
  readonly children: JSX.Element;
};

function BrowserOpeningSession(
  props: BrowserOpeningProps & { readonly shell: HTMLElement }
): JSX.Element {
  const root = untrack(() => props.root);
  const shell = untrack(() => props.shell);
  const timers = untrack(() => props.timers);
  const { isOpen, quietActivity, reveal, afterReveal } = createShellReveal(
    root,
    shell,
    timers
  );
  const gate = createRevealGate(
    timers,
    untrack(() => props.frames),
    reveal
  );
  return (
    <OpeningContext
      value={{
        queryTimers: () => (isOpen() ? timers : null),
        ready: () =>
          isOpen()
            ? finishOpeningAfterFonts({
                fonts: root.ownerDocument.fonts,
                timers,
                finish: () => {
                  timers.setTimeout(gate.request, 0);
                },
              })
            : undefined,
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

/** Coordinate application readiness with the browser's startup document and clock. */
export function BrowserOpening(props: BrowserOpeningProps): JSX.Element {
  const shell = () =>
    props.root.ownerDocument.querySelector<HTMLElement>(
      '[data-startup-shell], [data-fresh-landing-shell]'
    );
  return (
    <Show when={shell()} fallback={props.children}>
      {(found) => <BrowserOpeningSession {...props} shell={found()} />}
    </Show>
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

function OpeningStageWait(props: {
  readonly opening: ReturnType<typeof useTransition>;
  readonly children: JSX.Element;
}): JSX.Element {
  const [due, setDue] = createSignal(false);
  untrack(() => props.opening).stage(() => setDue(true));
  return <Show when={due()}>{props.children}</Show>;
}

/** Keep the startup experience available until the application can take over. */
export function OpeningStage(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const opening = useTransition();
  return (
    <Show when={opening.queryTimers() !== null} fallback={props.children}>
      <OpeningStageWait opening={opening}>{props.children}</OpeningStageWait>
    </Show>
  );
}

function OpeningStepWait(props: {
  readonly opening: ReturnType<typeof useTransition>;
  readonly timers: Timers | null;
  readonly children: JSX.Element;
}): JSX.Element {
  const [due, setDue] = createSignal(false);
  let alive = true;
  onCleanup(() => {
    alive = false;
  });
  const advance = (): void => {
    if (alive) setDue(true);
  };
  const opening = untrack(() => props.opening);
  const timers = untrack(() => props.timers);
  if (opening.step !== undefined) opening.step(advance);
  else timers?.setTimeout(advance, 0);
  return <Show when={due()}>{props.children}</Show>;
}

export function OpeningStep(props: {
  readonly afterReveal?: boolean;
  readonly children: JSX.Element;
}): JSX.Element {
  const opening = useTransition();
  const timers = () => opening.queryTimers();
  const shouldWait = () =>
    timers() !== null ||
    (props.afterReveal === true && opening.step !== undefined);
  return (
    <Show when={shouldWait()} fallback={props.children}>
      <OpeningStepWait opening={opening} timers={timers()}>
        {props.children}
      </OpeningStepWait>
    </Show>
  );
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
  createEffect(
    () =>
      ({
        timers: props.timers,
        delayMs: props.delayMs,
        immediateEvent: props.immediateEvent,
      }) as const,
    (args) =>
      scheduleAfterRevealOrInteraction({
        opening,
        timers: args.timers,
        fn: () => props.onDue(),
        delayMs: args.delayMs,
        ...(args.immediateEvent === undefined
          ? {}
          : { immediateEvent: args.immediateEvent }),
      })
  );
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
  readonly wrapBody?:
    | ((renderBody: () => JSX.Element) => JSX.Element)
    | undefined;
  readonly wrapNavigation?:
    | ((renderNav: () => JSX.Element) => JSX.Element)
    | undefined;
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
      emptyIcon={GamesArt}
      emptyTitle={props.emptyTitle}
      emptyBody={props.emptyBody}
      listReadyTestId={props.listReadyTestId}
      navItems={navItems()}
      tabItems={tabItems()}
      account={props.account}
      wrapBody={props.wrapBody}
      wrapNavigation={props.wrapNavigation}
    />
  );
}

const webPlayer = deferredModule(
  () => import('@pkgs/device-client-ts/wall-h5-reward')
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
  const player = untrack(() =>
    props.platform ? props.platform.rewards : browserRewards()
  );
  return (
    <RewardProviderRoot value={player}>{props.children}</RewardProviderRoot>
  );
}
