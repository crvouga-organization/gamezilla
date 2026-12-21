import { deferredModule } from '@pkgs/async-root-shared-ts/deferred';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { ActionNotice } from '@pkgs/ui-root-client-ts/action-notice';
import { useOptionalRouter } from '@pkgs/ui-root-client-ts/app-router';
import type { IconProps } from '@pkgs/ui-root-client-ts/create-icon';
import {
  EmptyState,
  type EmptyStateAction,
  type EmptyStateProps,
} from '@pkgs/ui-root-client-ts/empty-state';
import {
  ErrorState,
  type ErrorStateProps,
  type ErrorStateRetry,
  type ErrorStateSecondary,
} from '@pkgs/ui-root-client-ts/error-state';
import {
  CircleAlertIcon,
  ClockIcon,
  HouseIcon,
  InfoIcon,
  KeyRoundIcon,
  LockIcon,
  WifiOffIcon,
  XIcon,
} from '@pkgs/ui-root-client-ts/icons';
import { GamesArt } from '@pkgs/ui-root-client-ts/illustration-nav';
import { Main } from '@pkgs/ui-root-client-ts/landmarks';
import { LoadingState } from '@pkgs/ui-root-client-ts/loading-state';
import { MenuRow } from '@pkgs/ui-root-client-ts/menu-row';
import { MenuSection } from '@pkgs/ui-root-client-ts/menu-section';
import { Notice, type NoticeTone } from '@pkgs/ui-root-client-ts/notice';
import { PendingActivity } from '@pkgs/ui-root-client-ts/spinner';
import { StackVertical } from '@pkgs/ui-root-client-ts/stack';
import {
  StateBlock,
  StateBlockActions,
  StateBlockIcon,
} from '@pkgs/ui-root-client-ts/state-block';
import { useOptionalBreakpoint } from '@pkgs/ui-root-client-ts/theme-context';
import { ToastStack } from '@pkgs/ui-root-client-ts/toast-stack';
import { changeDestination } from '@pkgs/ui-root-client-ts/use-breadcrumb-nav';
import { VisuallyHidden } from '@pkgs/ui-root-client-ts/visually-hidden';
import { iconSize } from '@pkgs/ui-root-shared-ts/sizes';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  type Component,
  createSignal,
  dynamicComponent,
  For,
  Show,
} from 'solid-js';
import {
  type AlertLifetime,
  type AlertScope,
  alertPolicy,
  type ContentScope,
  statePolicy,
} from './content-policy';
import { Heading, Narrative } from './semantic-content';
import { Region, Section } from './semantic-section';
import './private-layout.css';
import type { Tracking } from './structure-policy';

type AlertsProps = {
  dataSet?: Tracking | undefined;
  children: JSX.Element;
} & (
  | { scope: 'prerequisite'; lifetime: 'condition' }
  | { scope: Exclude<AlertScope, 'prerequisite'>; lifetime: AlertLifetime }
);

/** Group simultaneous events so that they share dismissal and never displace the task. */
export function Alerts(props: AlertsProps): JSX.Element {
  const breakpoint = useOptionalBreakpoint();
  const policy = () => alertPolicy(props.scope, props.lifetime, breakpoint?.());
  return (
    <Show when={!policy().inline} fallback={props.children}>
      <ToastStack
        placement={policy().placement}
        reserve={policy().reserve}
        persistent={policy().persistent}
        dataSet={props.dataSet}
      >
        {props.children}
      </ToastStack>
    </Show>
  );
}

type AlertProps = {
  id?: string | undefined;
  dataSet?: Tracking | undefined;
  onDismiss?: (() => void) | undefined;
  children: JSX.Element;
} & (
  | { severity: NoticeTone; cause?: never }
  | {
      /** A missing connection always reads as the same warning, wherever it stops something. */
      cause: 'offline';
      severity?: never;
    }
);

function alertTone(props: AlertProps): NoticeTone {
  return props.cause === 'offline' ? 'warning' : props.severity;
}

export function Alert(props: AlertProps): JSX.Element {
  return (
    <Notice
      tone={alertTone(props)}
      icon={props.cause === 'offline' ? WifiOffIcon : undefined}
      id={props.id}
      onDismiss={props.onDismiss}
      dataSet={props.dataSet}
    >
      {props.children}
    </Notice>
  );
}

export type { EmptyStateAction };

type ScopedState = {
  scope: ContentScope;
  dataSet?: Tracking | undefined;
};

type Wait = ScopedState & {
  caption?: JSX.Element;
  /** What is coming, so the wait already has its layout: a list of rows. */
  awaiting?: 'list' | undefined;
};
type Activity = {
  scope: 'operation' | 'identity' | 'preview' | 'sync';
  dataSet?: Tracking | undefined;
} & (
  | { label?: string | undefined; announcedByParent?: never }
  | { announcedByParent: true; label?: never }
);

function isActivity(state: Wait | Activity): state is Activity {
  return (
    state.scope === 'operation' ||
    state.scope === 'sync' ||
    state.scope === 'identity' ||
    state.scope === 'preview'
  );
}

const ARRIVING_ROWS = [0, 1, 2, 3] as const;

function ArrivingRows(props: {
  caption: JSX.Element | undefined;
  dataSet: Tracking | undefined;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <StackVertical
      role="status"
      aria-busy
      dataSet={{ component: 'LoadingState', ...props.dataSet }}
    >
      <VisuallyHidden>{props.caption ?? t`Loading…`}</VisuallyHidden>
      <StackVertical aria-hidden>
        <MenuSection title={<span data-placeholder="short" />}>
          <For each={ARRIVING_ROWS}>
            {() => (
              <MenuRow
                title={<span data-placeholder="long" />}
                caption={<span data-placeholder="medium" />}
              />
            )}
          </For>
        </MenuSection>
      </StackVertical>
    </StackVertical>
  );
}

const PAGE_WAIT: Wait = { scope: 'page' };

function Waiting(props: { wait: Wait }): JSX.Element {
  const plan = () => statePolicy(props.wait.scope);
  return (
    <Show
      when={props.wait.awaiting === 'list'}
      fallback={
        <LoadingState
          caption={props.wait.caption}
          size={plan().size}
          variant={plan().variant}
          dataSet={props.wait.dataSet}
        />
      }
    >
      <ArrivingRows caption={props.wait.caption} dataSet={props.wait.dataSet} />
    </Show>
  );
}

/** A wait in the shape of what is coming when that is known, otherwise a spinner. */
export function Loading(props: Wait | Activity): JSX.Element {
  const activity = () => (isActivity(props) ? props : undefined);
  const wait = () => (isActivity(props) ? PAGE_WAIT : props);
  return (
    <Show when={activity()} fallback={<Waiting wait={wait()} />}>
      {(item) => (
        <PendingActivity
          scope={item().scope}
          label={item().label}
          decorative={item().announcedByParent}
          dataSet={item().dataSet}
        />
      )}
    </Show>
  );
}

type EmptyProps = ScopedState &
  Pick<EmptyStateProps, 'title' | 'body'> & {
    subject?: StateSubject | undefined;
    announce?: boolean;
  } & (
    | {
        action: EmptyStateAction;
        secondaryAction?: EmptyStateAction | undefined;
      }
    | { action?: undefined; secondaryAction?: never }
  );

export function Empty(props: EmptyProps): JSX.Element {
  return (
    <EmptyState
      anchored={props.scope === 'page'}
      variant={statePolicy(props.scope).variant}
      align={statePolicy(props.scope).align}
      role={props.announce ? 'status' : undefined}
      icon={props.subject === undefined ? undefined : topics[props.subject]}
      title={props.title}
      body={props.body}
      action={props.action}
      secondaryAction={props.secondaryAction}
      dataSet={props.dataSet}
    />
  );
}

type FailureRecovery =
  | {
      /** The primary recovery: try the same thing again. */
      retry: ErrorStateRetry;
      /** Another way forward, drawn as an outline beside the retry. */
      secondary?: ErrorStateSecondary | undefined;
      next?: never;
    }
  | {
      retry?: never;
      /** The way out when retrying cannot help, drawn as the primary action. */
      next: ErrorStateSecondary;
      secondary?: ErrorStateSecondary | undefined;
    };

type FailureProps = (ScopedState | { scope: 'application'; dataSet?: never }) &
  FailureRecovery &
  Pick<ErrorStateProps, 'title' | 'body' | 'details'> & {
    cause?: 'offline' | 'failure';
  };

function primaryRecovery(props: FailureRecovery): ErrorStateRetry {
  if (props.retry !== undefined) return props.retry;
  return {
    label: props.next.label,
    onClick: () => props.next.onClick(),
    cue: 'none',
    ...(props.next.dataSet === undefined
      ? {}
      : { dataSet: props.next.dataSet }),
  };
}

/** A failure always offers a primary way forward: a retry, or the next place to go. */
export function Failure(props: FailureProps): JSX.Element {
  const failure = () => (
    <ErrorState
      anchored={props.scope === 'page'}
      variant={
        statePolicy(props.scope === 'application' ? 'page' : props.scope)
          .variant
      }
      title={props.title}
      icon={props.cause === undefined ? undefined : topics[props.cause]}
      body={props.body}
      details={props.details}
      retry={primaryRecovery(props)}
      secondary={props.secondary}
      dataSet={props.dataSet}
    />
  );
  return (
    <Show when={props.scope === 'application'} fallback={failure()}>
      <Main>
        <Region purpose="recovery" dataSet={{ component: 'RootErrorBoundary' }}>
          {failure()}
        </Region>
      </Main>
    </Show>
  );
}

export type DenialView = {
  readonly subject: StateSubject;
  readonly title: string;
  readonly body?: string | undefined;
  readonly action?:
    | { readonly label: string; readonly onPress: () => void }
    | undefined;
  readonly dataSet: Tracking;
};

function useWayBack(): EmptyStateAction | undefined {
  const { t } = useLingui();
  const router = useOptionalRouter();
  if (router === undefined) return undefined;
  return {
    label: t`Go back`,
    onClick: () => changeDestination(router, { returnTo: '/' }),
  };
}

/**
 * Explains why a page or task is unavailable and offers the next permitted
 * action. A page with no permitted action still offers the way back, so a
 * denial is never a dead end.
 */
export function Restriction(props: {
  denial: DenialView;
  scope?: 'page' | 'task' | undefined;
}): JSX.Element {
  const back = useWayBack();
  const action = () => {
    const forward = props.denial.action;
    if (forward === undefined) return props.scope === 'task' ? undefined : back;
    return { label: <>{forward.label}</>, onClick: forward.onPress };
  };
  return (
    <Show
      when={props.scope === 'task'}
      fallback={
        <Empty
          scope="page"
          title={props.denial.title}
          body={props.denial.body}
          action={action()}
          subject={props.denial.subject}
          dataSet={props.denial.dataSet}
        />
      }
    >
      <ActionNotice
        icon={topics[props.denial.subject]}
        title={props.denial.title}
        body={props.denial.body}
        action={action()}
        dataSet={props.denial.dataSet}
      />
    </Show>
  );
}

export function Allowance(props: {
  title: JSX.Element;
  body: JSX.Element;
  action?: EmptyStateAction | undefined;
  dataSet?: Tracking;
}): JSX.Element {
  return (
    <ActionNotice
      icon={ClockIcon}
      title={props.title}
      body={props.body}
      action={props.action}
      dataSet={props.dataSet}
    />
  );
}

type IllustrationProps = Pick<IconProps, 'size' | 'dataSet'>;
type IllustrationComponent = Component<IllustrationProps>;

function IllustrationPlaceholder(props: IllustrationProps): JSX.Element {
  const edge = (): number =>
    typeof props.size === 'number' ? props.size : iconSize[props.size ?? 'xl'];
  return (
    <svg width={edge()} height={edge()} class="shrink-0" aria-hidden="true" />
  );
}

function deferredArt(
  load: () => Promise<IllustrationComponent>
): IllustrationComponent {
  let cached: IllustrationComponent | undefined;
  let pending: Promise<IllustrationComponent> | undefined;
  return function DeferredArt(props: IllustrationProps): JSX.Element {
    const [loaded, setLoaded] = createSignal<{
      readonly component: IllustrationComponent;
    } | null>(cached === undefined ? null : { component: cached });
    if (cached === undefined) {
      pending ??= load().then((component) => {
        cached = component;
        return component;
      });
      void pending.then((component) => {
        setLoaded({ component });
      });
    }
    const Mark = dynamicComponent(
      () => loaded()?.component ?? IllustrationPlaceholder
    );
    return <Mark {...props} />;
  };
}

type IllustrationModule = typeof import('@pkgs/ui-root-client-ts/illustration');
type IllustrationName = {
  [K in keyof IllustrationModule]: IllustrationModule[K] extends IllustrationComponent
    ? K
    : never;
}[keyof IllustrationModule];

const ILLUSTRATION_MODULE = deferredModule(
  () => import('@pkgs/ui-root-client-ts/illustration')
);

const art = (name: IllustrationName): IllustrationComponent =>
  deferredArt(() => ILLUSTRATION_MODULE.load().then((m) => m[name]));

const SearchArt = art('SearchArt');

const topics = {
  home: HouseIcon,
  friends: art('FriendsArt'),
  games: GamesArt,
  device: art('DeviceArt'),
  history: art('HistoryArt'),
  profile: art('ProfileArt'),
  search: SearchArt,
  matchmaking: art('MatchmakingArt'),
  stats: art('StatsArt'),
  archive: art('ArchiveArt'),
  notifications: art('NotificationsArt'),
  books: art('BooksArt'),
  puzzle: art('PuzzleArt'),
  tournaments: art('TournamentsArt'),
  automation: art('AutomationArt'),
  rewards: art('RewardsArt'),
  victory: art('VictoryArt'),
  settings: art('SettingsArt'),
  theme: art('ThemeArt'),
  rules: art('RulesArt'),
  'time-control': art('TimeControlArt'),
  locked: LockIcon,
  offline: WifiOffIcon,
  information: InfoIcon,
  permission: KeyRoundIcon,
  quota: ClockIcon,
  failure: CircleAlertIcon,
} as const;

export type StateSubject = keyof typeof topics;

/** Identify a subject at its point of use. The subject has no independent interaction or accessibility label. */
export function Subject(props: {
  subject: StateSubject;
  use?: 'entry' | 'reward' | 'destination' | 'preview';
}): JSX.Element {
  const Mark = dynamicComponent(() => topics[props.subject]);
  return (
    <Mark
      size={
        props.use === 'reward' || props.use === 'destination'
          ? '2xl'
          : props.use === 'preview'
            ? '3xl'
            : undefined
      }
    />
  );
}

type RecoveryProps = {
  title: JSX.Element;
  testId?: string | undefined;
} & (
  | { cause: 'loading'; body?: never; children?: never }
  | {
      cause:
        | 'missing'
        | 'unavailable'
        | 'offline'
        | 'unreachable'
        | 'unknown-route';
      body: JSX.Element;
      children: JSX.Element;
    }
  | {
      cause: 'stopped';
      body: JSX.Element;
      detail?: JSX.Element;
      children: JSX.Element;
    }
);

function Opening() {
  return <Loading scope="preview" announcedByParent />;
}

const recoverySymbols = {
  'unknown-route': SearchArt,
  unavailable: GamesArt,
  missing: GamesArt,
  offline: WifiOffIcon,
  stopped: GamesArt,
  unreachable: XIcon,
  loading: Opening,
};

export function Recovery(props: RecoveryProps): JSX.Element {
  const space = () => props.cause !== 'unknown-route';
  return (
    <StateBlock
      anchored={space() && props.cause !== 'stopped'}
      role={
        props.cause === 'loading'
          ? 'status'
          : props.cause === 'unreachable'
            ? 'alert'
            : undefined
      }
      dataSet={{
        ...(space() ? { component: 'SpaceRecoveryState' } : {}),
        ...(props.testId === undefined ? {} : { testid: props.testId }),
      }}
    >
      <StateBlockIcon
        icon={recoverySymbols[props.cause]}
        tone={props.cause === 'unreachable' ? 'destructive' : undefined}
      />
      <Show
        when={space()}
        fallback={<Heading purpose="recovery">{props.title}</Heading>}
      >
        <Section purpose="problem">
          <Heading purpose="recovery">{props.title}</Heading>
        </Section>
      </Show>
      <Show when={props.body}>
        <Show
          when={props.cause === 'stopped'}
          fallback={<Narrative purpose="overview">{props.body}</Narrative>}
        >
          <Section purpose="problem">
            <Narrative purpose="spaceIdentity" liveValue>
              {props.body}
            </Narrative>
          </Section>
        </Show>
      </Show>
      {props.cause === 'stopped' && props.detail}
      <Show when={props.cause !== 'loading'}>
        <Show
          when={space()}
          fallback={<StateBlockActions>{props.children}</StateBlockActions>}
        >
          <Section purpose="remedies">
            <Section purpose="recoveryActions">{props.children}</Section>
          </Section>
        </Show>
      </Show>
    </StateBlock>
  );
}

/** Closing a decision retains its subject through dismissal. A different subject gets fresh state. */
export function DecisionSubject<T extends object | string>(props: {
  readonly subject: T | null | undefined;
  readonly children: (item: T, pending: Accessor<boolean>) => JSX.Element;
}): JSX.Element {
  const [held] = createSignal<T | undefined>(
    (previous) => props.subject ?? previous
  );
  return (
    <Show when={held()} keyed>
      {(item) => props.children(item, () => props.subject === item)}
    </Show>
  );
}
