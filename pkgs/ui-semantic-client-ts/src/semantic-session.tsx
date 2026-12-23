import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import {
  ActivityIcon,
  ClockIcon,
  FlameIcon,
  GaugeIcon,
  SunIcon,
} from '@pkgs/ui-root-client-ts/icons';

import {
  HistoryStore,
  type HistoryStoreOptions,
} from '@pkgs/ui-root-shared-ts/history-store';
import type { JSX } from '@solidjs/web';
import {
  createContext,
  createMemo,
  createSignal,
  For,
  Match,
  Show,
  Switch,
  useContext,
} from 'solid-js';

export type SpaceSessionStatus = {
  readonly toolbar?: JSX.Element;
  readonly following?: boolean;
  readonly paused?: boolean;
  readonly content: JSX.Element;
  readonly readOnly: boolean;
  readonly checking?: boolean;
  readonly liveReadOnly?: boolean;
  readonly transientNotice?: boolean;
};

const Context = createContext<SpaceSessionStatus | null>(null);

function createMemoizedSessionStatus(
  readStatus: () => SpaceSessionStatus
): SpaceSessionStatus {
  const following = createMemo(() => readStatus().following === true);
  const paused = createMemo(() => readStatus().paused === true);
  const readOnly = createMemo(() => readStatus().readOnly);
  const checking = createMemo(() => readStatus().checking === true);
  const liveReadOnly = createMemo(
    () => readStatus().liveReadOnly ?? readStatus().readOnly
  );
  const transient = createMemo(() => readStatus().transientNotice === true);
  return {
    get toolbar() {
      return readStatus().toolbar;
    },
    get content() {
      return readStatus().content;
    },
    get following() {
      return following();
    },
    get paused() {
      return paused();
    },
    get readOnly() {
      return readOnly();
    },
    get checking() {
      return checking();
    },
    get liveReadOnly() {
      return liveReadOnly();
    },
    get transientNotice() {
      return transient();
    },
  };
}

export function SessionState(props: {
  value: SpaceSessionStatus;
  children: JSX.Element;
}): JSX.Element {
  const session = createMemoizedSessionStatus(() => props.value);
  return <Context value={session}>{props.children}</Context>;
}

export function useSpaceSessionStatus(): SpaceSessionStatus | null {
  return useContext(Context);
}

import { EmbeddedScreen } from '@pkgs/ui-root-client-ts/embedded-screen';
import {
  ProgressBar,
  type ProgressSegmentState,
} from '@pkgs/ui-root-client-ts/progress-bar';
import {
  type ScreenRefreshHandler,
  useScreenRefresh,
} from '@pkgs/ui-root-client-ts/pull-to-refresh';
import { StackHorizontal, StackVertical } from '@pkgs/ui-root-client-ts/stack';
import { StatusDot } from '@pkgs/ui-root-client-ts/status-dot';
import { participantInk } from '@pkgs/ui-root-shared-ts/color-palette';
import {
  type ProgressScope,
  type ProgressState,
  progressPlan,
} from './interaction-policy';
import { Narrative } from './semantic-content';
import {
  type ActivityPurpose,
  activityMeasure,
  type Tracking,
} from './structure-policy';

type ActivityProps = {
  route: string;
  purpose: ActivityPurpose;
  title: JSX.Element;
  description?: JSX.Element;
  actions?: JSX.Element | undefined;
  recordId?: string | undefined;
  inDocument?: boolean | undefined;
  /** Override pull-to-refresh, or pass `false` to disable. */
  onRefresh?: ScreenRefreshHandler | false | undefined;
  dataSet?: Tracking | undefined;
  children: JSX.Element;
};

/** A task within a host that already owns the navigation trail. A record keeps its own reading position. */
export function Activity(props: ActivityProps): JSX.Element {
  const screenRefresh = useScreenRefresh();
  const refresh = (): ScreenRefreshHandler | undefined => {
    if (props.onRefresh === false || props.inDocument === true) {
      return undefined;
    }
    if (props.onRefresh !== undefined) return props.onRefresh;
    return props.purpose !== 'task' ? screenRefresh() : undefined;
  };
  return (
    <EmbeddedScreen
      screenId={props.route}
      scrollScope={props.recordId}
      width={activityMeasure(props.purpose)}
      nested={props.inDocument}
      onRefresh={refresh()}
      title={props.title}
      subtitle={props.description}
      actions={props.actions}
      dataSet={props.dataSet}
    >
      {props.children}
    </EmbeddedScreen>
  );
}

export type { ProgressSegmentState };

type ProgressProps = {
  name: string;
  fraction: number;
  segments?: readonly ProgressSegmentState[] | undefined;
  dataSet?: Tracking;
} & (
  | { scope: 'job'; state: ProgressState; summary: JSX.Element }
  | { scope: 'deadline'; state?: never; summary?: never }
  | {
      scope: Exclude<ProgressScope, 'deadline' | 'job'>;
      state?: Exclude<ProgressState, 'failed'>;
      summary?: never;
    }
);

/** A measured amount. A deadline counts down and never promises completion. */
export function Progress(props: ProgressProps): JSX.Element {
  const plan = () => progressPlan(props.scope, props.state ?? 'active');
  return (
    <ProgressBar
      progress={props.fraction}
      label={plan().labelled ? props.name : undefined}
      accessibleLabel={plan().labelled ? undefined : props.name}
      description={props.summary}
      size={plan().size}
      tone={plan().tone}
      segments={props.segments}
      dataSet={props.dataSet}
    />
  );
}

/** Every contribution shares the participant assignment of the activity, including the viewer's own selection. */
export function Contributions<T extends { readonly by: string }>(props: {
  entries: readonly T[];
  title: JSX.Element;
  author: (entry: T) => JSX.Element;
  describe: (entry: T) => string;
  viewer: string;
  withdraw: { run: () => void; name: string; testId?: string };
  testId?: string;
}): JSX.Element {
  const ink = createMemo(() =>
    participantInk(props.entries.map((entry) => entry.by))
  );
  return (
    <Show when={props.entries.length > 0}>
      <Section purpose="legend" testId={props.testId}>
        <Narrative purpose="metadata">{props.title}</Narrative>
        <For each={props.entries}>
          {(entry) => (
            <Section purpose="attribute">
              <StatusDot color={ink()(entry.by)} />
              {props.author(entry)}
              <Narrative purpose="annotation">
                {props.describe(entry)}
              </Narrative>
              <Show when={entry.by === props.viewer}>
                <Activate
                  intent="clear-suggestion"
                  name={props.withdraw.name}
                  testId={props.withdraw.testId}
                  run={props.withdraw.run}
                />
              </Show>
            </Section>
          )}
        </For>
      </Section>
    </Show>
  );
}

type ExperimentOperation = { label: string; run: () => void };

const MAX_EXPERIMENT_COPIES = 10_000;

/** Runs a repeatable workload and announces measurements in completion order. */
export function Experiment(props: {
  trials: readonly [ExperimentOperation, ...ExperimentOperation[]];
  reset: ExperimentOperation;
  constraints: JSX.Element;
  copies: number;
  sample: () => JSX.Element;
  results: readonly { label: string; detail: string }[];
}): JSX.Element {
  const copyIndices = () => {
    const count = props.copies;
    assert.nonNegativeInteger(
      count,
      'experiment copies must be a non-negative integer'
    );
    assert.inRange(
      count,
      0,
      MAX_EXPERIMENT_COPIES,
      'experiment copies must be within bounds'
    );
    return Array.from({ length: count }, (_, i) => i);
  };
  return (
    <StackVertical gap="md" padding="md" dataSet={{ component: 'Experiment' }}>
      <StackHorizontal wrap gap="sm">
        <For each={props.trials}>
          {(trial) => <Action label={trial.label} run={trial.run} />}
        </For>
        <Action label={props.reset.label} run={props.reset.run} />
      </StackHorizontal>
      <Narrative purpose="metadata">{props.constraints}</Narrative>
      <StackHorizontal wrap gap="sm">
        <For each={copyIndices()}>{() => props.sample()}</For>
      </StackHorizontal>
      <Show when={props.results.length > 0}>
        <StackVertical gap="xs" aria-live="polite">
          <For each={props.results}>
            {(line) => (
              <Narrative purpose="metadata">
                {`${line.label}: ${line.detail}`}
              </Narrative>
            )}
          </For>
        </StackVertical>
      </Show>
    </StackVertical>
  );
}

type ClockSpeed = 'bullet' | 'blitz' | 'rapid' | 'classical' | 'daily';
type ClockPool = ClockSpeed | 'game';
const clocks = {
  bullet: FlameIcon,
  blitz: ActivityIcon,
  rapid: GaugeIcon,
  classical: ClockIcon,
  daily: SunIcon,
  game: GaugeIcon,
} as const;
type PaceSpec =
  | { subject: 'clock'; speed: ClockSpeed; children: JSX.Element }
  | { subject: 'rating'; pool: ClockPool | `${string}:${ClockPool}` };
function paceMark(pool: string) {
  switch (pool) {
    case 'bullet':
    case 'blitz':
    case 'rapid':
    case 'classical':
    case 'daily':
    case 'game':
      return clocks[pool];
    default:
      return undefined;
  }
}
/** Identify a time control or the corresponding rating pool. */
export function Pace(props: PaceSpec): JSX.Element {
  const mark = () =>
    paceMark(props.subject === 'rating' ? props.pool : props.speed);
  return (
    <Show when={mark()} keyed>
      {(Symbol) => (
        <Switch>
          <Match when={props.subject === 'rating'}>
            <Symbol size="md" />
          </Match>
          <Match when={props.subject !== 'rating' ? props : undefined}>
            {(game) => (
              <Section purpose="attribute">
                <Symbol size="sm" tone="secondary" />
                {game().children}
              </Section>
            )}
          </Match>
        </Switch>
      )}
    </Show>
  );
}

import { EdgeBanner } from '@pkgs/ui-root-client-ts/dismissible-top-banner';
import { Action, Activate } from './semantic-action';
import { Section, Supplementary } from './semantic-section';

type PerfSnapshot = {
  readonly fps: number;
  readonly slowFramePct: number;
  readonly longTaskCount: number;
  readonly maxLongTaskMs: number;
  readonly inpMs: number | null;
  readonly inpTarget: string | null;
  readonly longestScript: string | null;
  readonly heapMb: number | null;
};
type MetricHealth = 'good' | 'fair' | 'poor';

function fpsHealth(fps: number): MetricHealth {
  if (fps >= 58) return 'good';
  if (fps >= 45) return 'fair';
  return 'poor';
}

function MetricChip(props: {
  readonly label: string;
  readonly value: string;
  readonly health?: MetricHealth | undefined;
}): JSX.Element {
  return (
    <Section purpose="value">
      <Narrative purpose="detail">{props.label}</Narrative>
      <Narrative
        purpose="measurement"
        meaning={
          props.health === 'good'
            ? 'success'
            : props.health === 'fair'
              ? 'warning'
              : props.health === 'poor'
                ? 'failure'
                : undefined
        }
      >
        {props.value}
      </Narrative>
    </Section>
  );
}

function ExpandedMetrics(props: {
  readonly snap: PerfSnapshot;
  readonly onHide: () => void;
}): JSX.Element {
  const heapLabel = () =>
    props.snap.heapMb === null ? '—' : `${String(props.snap.heapMb)}MB`;
  return (
    <Supplementary subject="readings">
      <Section purpose="telemetry">
        <Section purpose="metrics">
          <MetricChip label="slow%" value={String(props.snap.slowFramePct)} />
          <MetricChip label="LTn" value={String(props.snap.longTaskCount)} />
          <MetricChip label="heap" value={heapLabel()} />
        </Section>
        <Show when={props.snap.longestScript}>
          {(script) => <Narrative purpose="detail">{script()}</Narrative>}
        </Show>
        <Show when={props.snap.inpTarget}>
          {(target) => <Narrative purpose="detail">{target()}</Narrative>}
        </Show>
        <Activate
          intent="dismiss-monitor"
          testId="perf-hud-hide"
          run={() => props.onHide()}
          name="Hide performance monitor"
        >
          <Narrative purpose="detail" meaning="active">
            {'Hide'}
          </Narrative>
        </Activate>
      </Section>
    </Supplementary>
  );
}

export type PerformanceMonitorProps = {
  /** The monitor is on. */
  readonly visible: boolean;
  /** The latest sampled metrics. */
  readonly snap: PerfSnapshot;
  /** Turn the monitor off from its expanded panel. */
  readonly onHide: () => void;
};

/** Observe live application performance and inspect a recorded sample. */
export function PerformanceMonitor(
  props: PerformanceMonitorProps
): JSX.Element {
  const [expanded, setExpanded] = createSignal(false);

  const inpLabel = () =>
    props.snap.inpMs === null ? '—' : `${String(props.snap.inpMs)}ms`;
  const maxLtLabel = () =>
    props.snap.maxLongTaskMs === 0
      ? '—'
      : `${String(props.snap.maxLongTaskMs)}ms`;

  return (
    <EdgeBanner
      position="top"
      visible={props.visible}
      sheet="paper"
      testId="perf-hud"
    >
      <Activate
        intent="inspect-performance"
        run={() => setExpanded((v) => !v)}
        name="Performance monitor"
        expanded={expanded()}
      >
        <MetricChip
          label="FPS"
          value={String(props.snap.fps)}
          health={fpsHealth(props.snap.fps)}
        />
        <MetricChip label="INP" value={inpLabel()} />
        <MetricChip label="maxLT" value={maxLtLabel()} />
      </Activate>
      <Show when={expanded()}>
        <ExpandedMetrics snap={props.snap} onHide={() => props.onHide()} />
      </Show>
    </EdgeBanner>
  );
}

import { DismissibleBanner } from '@pkgs/ui-root-client-ts/dismissible-top-banner';

type SessionAlertProps = {
  readonly cause: 'sign-in-expired' | 'update-required';
  readonly visible: boolean;
  readonly title: string;
  readonly message: JSX.Element;
  readonly onDismiss: () => void;
  readonly recovery: string;
  readonly onRecover: () => void;
  readonly recoveryDataSet?: Tracking;
  readonly dataSet?: Tracking;
};
export function Interruption(props: SessionAlertProps): JSX.Element {
  const policy = () => sessionInterruption(props.cause);
  return (
    <DismissibleBanner
      visible={props.visible}
      onDismiss={props.onDismiss}
      position={policy().position}
      tone={policy().tone}
      title={props.title}
      subtitle={props.message}
      actionLabel={props.recovery}
      onActionClick={props.onRecover}
      actionDataSet={props.recoveryDataSet}
      dataSet={props.dataSet}
    />
  );
}

const interruptions = {
  'sign-in-expired': { position: 'top', tone: 'warning' },
  'update-required': { position: 'top', tone: 'warning' },
} as const;
function sessionInterruption(cause: keyof typeof interruptions) {
  return interruptions[cause];
}

import type { Component } from 'solid-js';
export type RoomPuzzlePack = {
  readonly activity?: {
    readonly moves: number;
    readonly milestone?: string | undefined;
    readonly blocked: boolean;
  };
  readonly title: string;
  readonly description: string;
  readonly items: readonly { id: number; title: string; hint: string }[];
  readonly selected: number;
  readonly solved: readonly number[];
  readonly complete: boolean;
  readonly status: string;
  readonly disabled: boolean;
  readonly occupied: boolean;
  readonly seat: number;
  readonly vacant: number;
  readonly canUndo: boolean;
  readonly canRestart: boolean;
  readonly Board: Component;
  readonly Controls?: Component<{ close: () => void }>;
  readonly Editor?: Component<{ close: () => void }>;
  readonly select: (id: number) => void;
  readonly take: () => void;
  readonly leave: () => void;
  readonly undo: () => void;
  readonly restart: () => void;
};

export type RecentTasks = Pick<
  HistoryStore,
  'getSnapshot' | 'getIds' | 'subscribe' | 'touch'
>;

export function recentTasks(
  kv: HistoryStoreOptions['kv'],
  storageKey: NonNullable<HistoryStoreOptions['storageKey']>
): RecentTasks {
  const recent = new HistoryStore({ kv, storageKey, limit: 8 });
  void recent.hydrate();
  return recent;
}
