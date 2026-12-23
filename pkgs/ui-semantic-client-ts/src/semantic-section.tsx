import { useTimers } from '@pkgs/clock-client-ts/solid';
import { usePathname } from '@pkgs/ui-root-client-ts/app-router';
import { Card } from '@pkgs/ui-root-client-ts/card';
import { Grid } from '@pkgs/ui-root-client-ts/grid';
import { LayoutHost } from '@pkgs/ui-root-client-ts/layout-host';
import { createMeasure } from '@pkgs/ui-root-client-ts/measure';
import { ScreenBodyScrollView } from '@pkgs/ui-root-client-ts/screen-body-scroll-view';
import { KeepAlivePane } from '@pkgs/ui-root-client-ts/screen-focus';
import { createScrollTarget } from '@pkgs/ui-root-client-ts/scroll';
import { ScrollView } from '@pkgs/ui-root-client-ts/scroll-view';
import { StackHorizontal } from '@pkgs/ui-root-client-ts/stack';
import { Tabs } from '@pkgs/ui-root-client-ts/tabs';
import { useOptionalBreakpoint } from '@pkgs/ui-root-client-ts/theme-context';
import { normalizePath } from '@pkgs/ui-root-shared-ts/href';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  type Component,
  createContext,
  createEffect,
  createMemo,
  createSignal,
  For,
  Match,
  onSettled,
  Show,
  Switch,
  untrack,
  useContext,
} from 'solid-js';
import './private-layout.css';
import type { Tracking } from './structure-policy';
import {
  adaptiveSection,
  contextualPlan,
  type ListingPurpose,
  listingPlan,
  type RegionPurpose,
  type Relationship,
  regionPlan,
  relatedPlan,
  type SectionContext,
  type SectionPlan,
  type SectionPurpose,
  sectionPlan,
} from './structure-policy';

type Content = {
  readonly children?: JSX.Element;
  readonly dataSet?: Tracking | undefined;
  readonly testId?: string | undefined;
};
type NamedPurpose =
  | 'portrait'
  | 'wordActions'
  | 'alternativeActions'
  | 'moreActions';
type BoardPurpose = 'playArea' | 'promotion';
type SectionProps = Content &
  (
    | {
        purpose: Exclude<
          SectionPurpose,
          | SectionContext['purpose']
          | NamedPurpose
          | BoardPurpose
          | 'replaySummary'
        >;
      }
    | { purpose: NamedPurpose; name: string }
    | { purpose: 'promotion' }
    | { purpose: 'replaySummary'; boardState: string; ply: number }
    | {
        purpose: 'playArea';
        reviewing: boolean;
        board: ((available: Accessor<boolean>) => JSX.Element) | undefined;
        children?: never;
      }
    | SectionContext
  );

function isContextual(props: SectionProps): props is Content & SectionContext {
  return (
    'scope' in props ||
    'current' in props ||
    'first' in props ||
    'rated' in props ||
    'active' in props ||
    'unavailable' in props
  );
}

function sectionName(plan: SectionPlan) {
  if (plan.kind) return 'Surface';
  if (plan.direction === 'horizontal') return 'StackHorizontal';
  return plan.direction === 'vertical' ? 'StackVertical' : 'Stack';
}

function attach(
  plan: SectionPlan,
  props: SectionProps,
  content: Accessor<JSX.Element> = () => props.children
): SectionPlan {
  const host: SectionPlan = {
    ...plan,
    get children() {
      return content();
    },
    get testId() {
      return props.testId;
    },
    get 'aria-label'() {
      return 'name' in props ? props.name : undefined;
    },
  };
  if (props.purpose === 'replaySummary')
    Object.defineProperty(host, 'dataSet', {
      get: () => ({
        'shown-position': props.boardState,
        ply: String(props.ply),
      }),
    });
  else if ('dataSet' in props)
    Object.defineProperty(host, 'dataSet', {
      get: () =>
        plan.dataSet ? { ...props.dataSet, ...plan.dataSet } : props.dataSet,
    });
  if (props.purpose === 'playArea' || props.purpose === 'promotion')
    bindPlayArea(host, props);
  return host;
}

function bindPlayArea(
  host: SectionPlan,
  props: Extract<SectionProps, { purpose: BoardPurpose }>
) {
  const reveal = createScrollTarget();
  host.scrollTarget = reveal.target;
  const restore = () =>
    reveal.scrollIntoView({
      behavior: 'instant',
      block: 'nearest',
      scope: 'scroller',
    });
  if (props.purpose === 'promotion') {
    onSettled(() => {
      reveal.scrollIntoView({ behavior: 'instant' });
    });
    return;
  }
  const area = createMeasure();
  host.measureTarget = area.target;
  Object.defineProperty(host, 'children', {
    get: () => props.board?.(() => area.width() > 0),
  });
  createEffect(
    () => props.reviewing,
    (reviewing, before) => {
      if (before && !reviewing) restore();
    }
  );
}

function resolveSection(props: SectionProps) {
  if (isContextual(props)) {
    const content = createMemo(() => props.children);
    return createMemo(() => attach(contextualPlan(props), props, content));
  }
  const purpose = untrack(() => props.purpose);
  if (
    purpose === 'notification' ||
    purpose === 'followUp' ||
    purpose === 'puzzleSession' ||
    purpose === 'simultaneousSessions'
  ) {
    const content = createMemo(() => props.children);
    const breakpoint = useOptionalBreakpoint();
    return createMemo(() =>
      attach(
        adaptiveSection(
          purpose,
          breakpoint?.() === 'desktop' ? 'wide' : 'compact'
        ),
        props,
        content
      )
    );
  }
  const fixed = attach(sectionPlan(purpose), props);
  return () => fixed;
}

/** A group with one purpose for its lifetime. Context changes keep the same host and children. */
export function Section(props: SectionProps): JSX.Element {
  const plan = untrack(() => resolveSection(props));
  return (
    <LayoutHost
      of={plan()}
      direction={plan().direction}
      name={sectionName(plan())}
      painted={plan().kind !== undefined}
    />
  );
}

/** A self-contained step of a workflow, with an independent section landmark. */
export function Task(
  props: Pick<Content, 'children' | 'dataSet'> & {
    readonly complete?: boolean | undefined;
  }
): JSX.Element {
  return (
    <Card tone={props.complete ? 'success' : undefined} dataSet={props.dataSet}>
      {props.children}
    </Card>
  );
}

/**
 * Related units retain their document order as available space changes.
 * Figures and peer choices share each row equally, never break a label, and
 * move whole to the next row when they do not fit, so no row leaves a hole.
 */
export function Related(
  props: Content & { relationship: Relationship }
): JSX.Element {
  const plan = () => relatedPlan(props.relationship);
  const gridDataSet = () =>
    props.relationship === 'settings' || props.relationship === 'attributes'
      ? { ...props.dataSet, related: props.relationship }
      : props.dataSet;
  return (
    <Show
      when={plan().fit}
      fallback={
        <Grid
          columns={plan().columns ?? 1}
          align={plan().align}
          gap={plan().gap}
          testId={props.testId}
          dataSet={gridDataSet()}
        >
          {props.children}
        </Grid>
      }
    >
      <StackHorizontal
        wrap
        gap={plan().gap}
        testId={props.testId}
        dataSet={{ ...props.dataSet, related: 'fit' }}
      >
        {props.children}
      </StackHorizontal>
    </Show>
  );
}

type NamedRegion = 'moves' | 'candidates' | 'diagnostics';
type Region = { children: JSX.Element; dataSet?: Tracking } & (
  | { purpose: NamedRegion; name: string }
  | { purpose: Exclude<RegionPurpose, NamedRegion>; name?: never }
);

/** An independent task within a larger workspace. Named regions remain reachable by keyboard. */
export function Region(props: Region): JSX.Element {
  return (
    <ScrollView
      {...regionPlan(props.purpose)}
      aria-label={props.name}
      dataSet={
        props.purpose === 'moves'
          ? { ...props.dataSet, 'record-outline': 'true' }
          : props.dataSet
      }
    >
      {props.children}
    </ScrollView>
  );
}

/** The records of a directory keep their place as the user visits other pages. */
export function Records(props: {
  purpose: ListingPurpose;
  children: JSX.Element;
}): JSX.Element {
  return (
    <ScreenBodyScrollView {...listingPlan(props.purpose)}>
      {props.children}
    </ScreenBodyScrollView>
  );
}

import { Divider } from '@pkgs/ui-root-client-ts/divider';

const segments = {
  statechart: { group: 'statechart', relationship: 'dependency' },
  evidence: { group: 'chapter', relationship: 'supplement' },
  readings: { group: 'unit', relationship: 'supplement' },
  results: { group: 'sequence', relationship: 'supplement' },
  attribute: { group: 'unit', relationship: 'record' },
  participants: { group: null, relationship: 'supplement' },
  traits: { group: null, relationship: 'supplement' },
  seed: { group: null, relationship: 'supplement' },
} as const;

export function Supplementary(props: {
  readonly subject: keyof typeof segments;
  readonly children: JSX.Element;
}): JSX.Element {
  const plan = () => segments[props.subject];
  const contents = () =>
    plan().relationship === 'record' ? (
      <>
        {props.children}
        <Divider />
      </>
    ) : (
      <>
        <Divider
          orientation={
            plan().relationship === 'dependency' ? 'vertical' : 'horizontal'
          }
        />
        {props.children}
      </>
    );
  return (
    <Show when={plan().group} fallback={contents()}>
      {(group) => <Section purpose={group()}>{contents()}</Section>}
    </Show>
  );
}

const PREWARM_INITIAL_DELAY_MS = 120;
const PREWARM_STEP_DELAY_MS = 60;
type Destination = {
  readonly path: string;
  readonly component?: Component & {
    readonly preload?: () => Promise<unknown>;
  };
};
function useIdleTabPrewarm<T extends Destination>(args: {
  readonly ready: Accessor<boolean>;
  readonly tabRoutes: readonly T[];
  readonly mountedTabs: Accessor<readonly T[]>;
  readonly onPrewarm: (route: T) => void;
}): void {
  const timers = useTimers();
  createEffect(
    () => ({ ready: args.ready(), mounted: args.mountedTabs() }),
    ({ ready, mounted }) => {
      if (!ready) return undefined;
      const next = args.tabRoutes.find((route) => !mounted.includes(route));
      if (next === undefined) return undefined;
      const delay =
        mounted.length <= 1 ? PREWARM_INITIAL_DELAY_MS : PREWARM_STEP_DELAY_MS;
      let cancelled = false;
      const mount = () => {
        if (!cancelled) args.onPrewarm(next);
      };
      const handle = timers.setTimeout(() => {
        const loading = next.component?.preload?.();
        if (loading === undefined) mount();
        else void loading.then(mount, () => undefined);
      }, delay);
      return () => {
        cancelled = true;
        timers.clearTimeout(handle);
      };
    }
  );
}

function useMountedTabs<T extends Destination>(args: {
  readonly tabRoutes: readonly T[];
  readonly activeTab: Accessor<T | undefined>;
  readonly prewarmReady: Accessor<boolean>;
}): Accessor<readonly T[]> {
  const [prewarmed, setPrewarmed] = createSignal<readonly T[]>([]);
  const mountedTabs = createMemo<readonly T[]>((prev = []) => {
    let next = prev;
    const current = args.activeTab();
    if (current !== undefined && !next.includes(current)) {
      next = [...next, current];
    }
    for (const route of prewarmed()) {
      if (!next.includes(route)) next = [...next, route];
    }
    return next;
  });
  useIdleTabPrewarm({
    ready: args.prewarmReady,
    tabRoutes: args.tabRoutes,
    mountedTabs,
    onPrewarm: (route) =>
      setPrewarmed((prev) => (prev.includes(route) ? prev : [...prev, route])),
  });
  return mountedTabs;
}

type Journey<T extends Destination> = {
  mounted: Accessor<readonly T[]>;
  active: Accessor<T | undefined>;
};
export function useDestinations<T extends Destination>(
  routes: readonly T[],
  ready: Accessor<boolean>
): Journey<T> {
  const path = usePathname();
  const active = createMemo(() => {
    const location = path();
    return routes.find((route) => normalizePath(route.path) === location);
  });
  const mounted = useMountedTabs({
    tabRoutes: routes,
    activeTab: active,
    prewarmReady: () => active() !== undefined && ready(),
  });
  return { mounted, active };
}

export function Destinations<T extends Destination>(props: {
  routes: Journey<T>;
  open: (entry: T) => JSX.Element;
  fallback?: JSX.Element;
  navigation: JSX.Element;
}): JSX.Element {
  return (
    <Section purpose="workspace">
      <Section purpose="tabViewport">
        <For each={props.routes.mounted()}>
          {(route) => (
            <KeepAlivePane
              paneId={route.path}
              active={() => props.routes.active() === route}
            >
              {props.open(route)}
            </KeepAlivePane>
          )}
        </For>
        <Show when={props.routes.active() === undefined}>{props.fallback}</Show>
      </Section>
      {props.navigation}
    </Section>
  );
}

const EMPTY_RETAINED: Accessor<ReadonlySet<string>> = () => new Set();
const RetainedRoutesContext =
  createContext<Accessor<ReadonlySet<string>>>(EMPTY_RETAINED);

type PrimaryJourneyProps =
  | {
      readonly destinations: readonly Destination[];
      readonly retained?: readonly string[] | undefined;
      readonly primary: JSX.Element;
      readonly children: JSX.Element;
    }
  | {
      readonly purpose: 'retained-pane';
      readonly paneId: string;
      readonly active: Accessor<boolean>;
      readonly children: JSX.Element;
    }
  | {
      readonly purpose: 'retained-fallback';
      readonly path: string;
      readonly children: JSX.Element;
    };

function RetainedFallback(props: {
  readonly path: string;
  readonly children: JSX.Element;
}): JSX.Element {
  const retained = useContext(RetainedRoutesContext);
  return (
    <Show when={!retained().has(normalizePath(props.path))}>
      {props.children}
    </Show>
  );
}

function PrimaryJourneyRoot(props: {
  readonly destinations: readonly { readonly path: string }[];
  readonly retained?: readonly string[] | undefined;
  readonly primary: JSX.Element;
  readonly children: JSX.Element;
}): JSX.Element {
  const path = usePathname();
  const paths = createMemo(
    () => new Set(props.destinations.map((route) => normalizePath(route.path)))
  );
  const retained = createMemo(
    () => new Set((props.retained ?? []).map((entry) => normalizePath(entry)))
  );
  return (
    <RetainedRoutesContext value={retained}>
      <KeepAlivePane paneId="__tabs__" active={() => paths().has(path())}>
        {props.primary}
      </KeepAlivePane>
      {props.children}
    </RetainedRoutesContext>
  );
}

export function PrimaryJourney(props: PrimaryJourneyProps): JSX.Element {
  return (
    <Switch>
      <Match
        when={
          'purpose' in props && props.purpose === 'retained-pane'
            ? props
            : undefined
        }
      >
        {(pane) => (
          <KeepAlivePane paneId={pane().paneId} active={pane().active}>
            <RetainedRoutesContext value={EMPTY_RETAINED}>
              {props.children}
            </RetainedRoutesContext>
          </KeepAlivePane>
        )}
      </Match>
      <Match
        when={
          'purpose' in props && props.purpose === 'retained-fallback'
            ? props
            : undefined
        }
      >
        {(fallback) => (
          <RetainedFallback path={fallback().path}>
            {props.children}
          </RetainedFallback>
        )}
      </Match>
      <Match when={!('purpose' in props) ? props : undefined}>
        {(root) => (
          <PrimaryJourneyRoot
            destinations={root().destinations}
            retained={root().retained}
            primary={root().primary}
          >
            {props.children}
          </PrimaryJourneyRoot>
        )}
      </Match>
    </Switch>
  );
}

export type Topic<K extends string> = {
  readonly value: K;
  readonly label: string;
  readonly badge?: string | number | undefined;
  readonly testId?: string | undefined;
};
type TopicsProps<K extends string> = {
  /**
   * `directory`: filters over a directory page's records. The tab row stays
   * put and the chosen records scroll under it.
   * `sections`: sections of a page or sheet, which scroll with it.
   * Both draw the same tab row; only the scrolling differs.
   */
  readonly purpose: 'directory' | 'sections';
  readonly label: string;
  readonly topics: readonly Topic<K>[];
  readonly current: K;
  readonly choose: (value: K) => void;
  readonly keepMounted?: boolean | undefined;
  readonly testId?: string;
  readonly children: (value: K) => JSX.Element;
};

/**
 * Mutually exclusive views of one place: one tab row, the same on every page
 * and sheet, with accessible keyboard navigation. A single topic shows its
 * view without a tab row.
 */
export function Topics<K extends string>(props: TopicsProps<K>): JSX.Element {
  const directory = (): boolean => props.purpose === 'directory';
  const panel = (value: K): JSX.Element => (
    <Show when={directory()} fallback={props.children(value)}>
      <ScreenBodyScrollView fill scrollScope={value}>
        {props.children(value)}
      </ScreenBodyScrollView>
    </Show>
  );
  return (
    <Show when={props.topics.length > 1} fallback={panel(props.current)}>
      <Tabs<K>
        aria-label={props.label}
        fill={directory()}
        items={props.topics}
        value={props.current}
        onValueChange={props.choose}
        keepMounted={props.keepMounted}
        testId={props.testId}
      >
        {panel}
      </Tabs>
    </Show>
  );
}
