import { ActionNotice } from '@pkgs/ui-root-client-ts/action-notice';
import {
  EmptyState,
  type EmptyStateAction,
  type EmptyStateProps,
} from '@pkgs/ui-root-client-ts/empty-state';
import {
  ErrorState,
  type ErrorStateProps,
  type ErrorStateRecovery,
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
import {
  ArchiveArt,
  AutomationArt,
  BooksArt,
  DeviceArt,
  FriendsArt,
  GamesArt,
  HistoryArt,
  MatchmakingArt,
  NotificationsArt,
  ProfileArt,
  PuzzleArt,
  RewardsArt,
  RulesArt,
  SearchArt,
  SettingsArt,
  StatsArt,
  ThemeArt,
  TimeControlArt,
  TournamentsArt,
  VictoryArt,
} from '@pkgs/ui-root-client-ts/illustration';
import { LoadingState } from '@pkgs/ui-root-client-ts/loading-state';
import { Notice, type NoticeTone } from '@pkgs/ui-root-client-ts/notice';
import { PendingActivity } from '@pkgs/ui-root-client-ts/spinner';
import { useOptionalBreakpoint } from '@pkgs/ui-root-client-ts/theme-context';
import { ToastStack } from '@pkgs/ui-root-client-ts/toast-stack';
import type { JSX } from '@solidjs/web';
import { type Accessor, createSignal, dynamicComponent, Show } from 'solid-js';
import {
  type AlertLifetime,
  type AlertScope,
  alertPolicy,
  type ContentScope,
  statePolicy,
} from './content-policy';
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
  const policy = () =>
    alertPolicy(
      props.scope,
      props.lifetime,
      props.scope === 'initial-blocker' || props.scope === 'prerequisite'
        ? breakpoint?.()
        : undefined
    );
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

type Wait = ScopedState & { caption?: JSX.Element };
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

export function Loading(props: Wait | Activity): JSX.Element {
  const activity = () => (isActivity(props) ? props : undefined);
  const wait = () => (isActivity(props) ? undefined : props);
  const plan = () => statePolicy(wait()?.scope ?? 'page');
  return (
    <Show
      when={activity()}
      fallback={
        <LoadingState
          caption={wait()?.caption}
          size={plan().size}
          variant={plan().variant}
          dataSet={props.dataSet}
        />
      }
    >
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

type FailureProps = (ScopedState | { scope: 'application'; dataSet?: never }) &
  ErrorStateRecovery &
  Pick<ErrorStateProps, 'title' | 'body' | 'details'> & {
    cause?: 'offline' | 'failure';
  };

export function Failure(props: FailureProps): JSX.Element {
  const failure = () => (
    <ErrorState
      variant={
        statePolicy(props.scope === 'application' ? 'page' : props.scope)
          .variant
      }
      title={props.title}
      icon={props.cause === undefined ? undefined : topics[props.cause]}
      body={props.body}
      details={props.details}
      {...(props.retry === undefined
        ? {
            get secondary() {
              return props.secondary;
            },
          }
        : {
            get retry() {
              return props.retry;
            },
            get secondary() {
              return props.secondary;
            },
          })}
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

/** Explains why a page or task is unavailable and offers the next permitted action. */
export function Restriction(props: {
  denial: DenialView;
  scope?: 'page' | 'task' | undefined;
}): JSX.Element {
  const action = () => {
    const forward = props.denial.action;
    return forward && { label: <>{forward.label}</>, onClick: forward.onPress };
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

const topics = {
  home: HouseIcon,
  friends: FriendsArt,
  games: GamesArt,
  device: DeviceArt,
  history: HistoryArt,
  profile: ProfileArt,
  search: SearchArt,
  matchmaking: MatchmakingArt,
  stats: StatsArt,
  archive: ArchiveArt,
  notifications: NotificationsArt,
  books: BooksArt,
  puzzle: PuzzleArt,
  tournaments: TournamentsArt,
  automation: AutomationArt,
  rewards: RewardsArt,
  victory: VictoryArt,
  settings: SettingsArt,
  theme: ThemeArt,
  rules: RulesArt,
  'time-control': TimeControlArt,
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

import { Main } from '@pkgs/ui-root-client-ts/landmarks';
import {
  StateBlock,
  StateBlockActions,
  StateBlockIcon,
} from '@pkgs/ui-root-client-ts/state-block';
import { Heading, Narrative } from './semantic-content';
import { Region, Section } from './semantic-section';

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
