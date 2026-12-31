import { createSteadyMemo } from '@platform/clock-client/steady';
import { isEqual } from '@platform/equal-shared/is-equal';
import { useLingui } from '@platform/lingui-solid-client/macro';
import {
  ActionNotice,
  OutdatedNotice,
  type OutdatedNoticeProps,
} from '@platform/ui-client/action-notice';
import { useOptionalRouter } from '@platform/ui-client/app-router';
import {
  EmptyState,
  type EmptyStateAction,
  type EmptyStateProps,
} from '@platform/ui-client/empty-state';
import {
  ErrorState,
  type ErrorStateProps,
  type ErrorStateRetry,
  type ErrorStateSecondary,
  ReadError,
  type ReadErrorProps,
} from '@platform/ui-client/error-state';
import { ClockIcon, WifiOffIcon, XIcon } from '@platform/ui-client/icons';
import { GamesArt, GameTableArt } from '@platform/ui-client/illustration-nav';
import { Main } from '@platform/ui-client/landmarks';
import { LoadingState } from '@platform/ui-client/loading-state';
import { MenuRow } from '@platform/ui-client/menu-row';
import { MenuSection } from '@platform/ui-client/menu-section';
import { Notice, type NoticeProps } from '@platform/ui-client/notice';
import { PendingActivity } from '@platform/ui-client/spinner';
import { StackVertical } from '@platform/ui-client/stack';
import {
  StateBlock,
  StateBlockActions,
  StateBlockIcon,
} from '@platform/ui-client/state-block';
import { useOptionalBreakpoint } from '@platform/ui-client/theme-context';
import { ToastStack } from '@platform/ui-client/toast-stack';
import { changeDestination } from '@platform/ui-client/use-breadcrumb-nav';
import { VisuallyHidden } from '@platform/ui-client/visually-hidden';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  dynamicComponent,
  For,
  Match,
  Show,
  Switch,
} from 'solid-js';
import {
  type AlertLifetime,
  type AlertScope,
  alertPolicy,
  type ContentScope,
  statePolicy,
} from './content-policy';
import { Heading, Narrative } from './semantic-content';
import { topics } from './semantic-identity';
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

type AlertProps = Pick<NoticeProps, 'id' | 'onDismiss' | 'dismissLabel'> & {
  dataSet?: Tracking | undefined;
  action?:
    | {
        readonly label: JSX.Element;
        readonly run: () => void;
        readonly dataSet?: Tracking | undefined;
      }
    | undefined;
  children: JSX.Element;
} & (
    | { severity: NonNullable<NoticeProps['tone']>; cause?: never }
    | {
        /** A missing connection always reads as the same warning, wherever it stops something. */
        cause: 'offline';
        severity?: never;
      }
  );

function noticeAction(action: AlertProps['action']): NoticeProps['action'] {
  return action && { ...action, onClick: () => action.run() };
}

export function Alert(props: AlertProps): JSX.Element {
  return (
    <Notice
      tone={props.cause === 'offline' ? 'warning' : props.severity}
      icon={props.cause === 'offline' ? WifiOffIcon : undefined}
      id={props.id}
      action={noticeAction(props.action)}
      onDismiss={props.onDismiss}
      dismissLabel={props.dismissLabel}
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

type EmptyWords =
  | {
      subject?: StateSubject | undefined;
      title: JSX.Element;
      body: JSX.Element;
    }
  | {
      /** Someone keeps this private. The explanation is always the same. */
      subject: 'private';
      title: JSX.Element;
      body?: never;
    };

type EmptyProps = ScopedState &
  EmptyWords & {
    announce?: boolean;
    /**
     * The read behind the records. While it runs the wait has the shape of a
     * list, and a failed read says so, so neither looks like "nothing here".
     */
    read?:
      | { pending: boolean; failure?: Omit<FailedRead, 'scope'> | undefined }
      | undefined;
    /** The page's own main action is on screen too, so this one is quieter. */
    besideMainAction?: boolean | undefined;
  } & (
    | {
        action: EmptyStateAction;
        secondaryAction?: EmptyStateAction | undefined;
      }
    | { action?: undefined; secondaryAction?: never }
  );

type NothingHereProps = ScopedState &
  Pick<EmptyStateProps, 'title' | 'body' | 'action' | 'secondaryAction'> & {
    subject?: keyof typeof topics | undefined;
    announce?: boolean | undefined;
    besideMainAction?: boolean | undefined;
  };

const emptyPageArt = { ...topics, games: GameTableArt };

function NothingHere(props: NothingHereProps): JSX.Element {
  const art = () => (props.scope === 'page' ? emptyPageArt : topics);
  return (
    <EmptyState
      anchored={props.scope === 'page'}
      variant={statePolicy(props.scope).variant}
      align={statePolicy(props.scope).align}
      role={props.announce ? 'status' : undefined}
      icon={props.subject === undefined ? undefined : art()[props.subject]}
      title={props.title}
      body={props.body}
      action={props.action}
      actionWeight={
        props.scope === 'page' && !props.besideMainAction ? 'main' : 'quiet'
      }
      secondaryAction={props.secondaryAction}
      dataSet={props.dataSet}
    />
  );
}

/** Stands in for records that are not there: still arriving, failed to load, private, or none yet. */
export function Empty(props: EmptyProps): JSX.Element {
  const { t } = useLingui();
  const body = () =>
    props.subject === 'private' ? t`They choose who can see this.` : props.body;
  return (
    <Show
      when={!props.read?.pending}
      fallback={<Loading scope={props.scope} awaiting="list" />}
    >
      <Show
        when={props.read?.failure}
        fallback={<NothingHere {...props} body={body()} />}
      >
        {(failure) => <ReadFailure {...failure()} scope={props.scope} />}
      </Show>
    </Show>
  );
}

type FailedRead = ScopedState &
  Pick<ReadErrorProps, 'title' | 'retry' | 'offline'>;

type ReadFailureProps =
  | ({ read: 'absent' } & FailedRead)
  | ({ read: 'outdated'; title?: never } & ScopedState &
      Pick<OutdatedNoticeProps, 'retry' | 'asOf'>);

function ReadFailure(props: FailedRead): JSX.Element {
  return (
    <ReadError
      anchored={props.scope === 'page'}
      variant={statePolicy(props.scope).variant}
      title={props.title}
      offline={props.offline}
      retry={props.retry}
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
      next: Omit<ErrorStateSecondary, 'cue'>;
      secondary?: ErrorStateSecondary | undefined;
    };

type OtherFailureProps = (
  | ScopedState
  | { scope: 'application'; dataSet?: never }
) &
  FailureRecovery &
  Pick<ErrorStateProps, 'title' | 'body' | 'details'> & {
    cause?: 'offline' | 'failure';
  };

function primaryRecovery({ retry, next }: FailureRecovery): ErrorStateRetry {
  if (retry !== undefined) return retry;
  return {
    label: next.label,
    onClick: () => next.onClick(),
    cue: 'none',
    ...(next.dataSet === undefined ? {} : { dataSet: next.dataSet }),
  };
}

type FailureProps = ReadFailureProps | (OtherFailureProps & { read?: never });

/**
 * A failure always offers a primary way forward. For a failed read, say what
 * it left: `absent` when there is nothing to show, `outdated` when earlier
 * content stays on screen. The advice, icon and retry are then the same
 * everywhere. Any other failure offers its own retry or the next place to go.
 */
export function Failure(props: FailureProps): JSX.Element {
  return (
    <Switch>
      <Match when={props.read === undefined ? props : undefined}>
        {(other) => <OtherFailure {...other()} />}
      </Match>
      <Match when={props.read === 'absent' ? props : undefined}>
        {(failed) => <ReadFailure {...failed()} />}
      </Match>
      <Match when={props.read === 'outdated' ? props : undefined}>
        {(stale) => (
          <OutdatedNotice
            asOf={stale().asOf}
            retry={stale().retry}
            dataSet={stale().dataSet}
          />
        )}
      </Match>
    </Switch>
  );
}

function OtherFailure(props: OtherFailureProps): JSX.Element {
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
        <Region
          purpose="recovery"
          dataSet={{
            component: 'RootErrorBoundary',
            testid: 'root-error-boundary',
          }}
        >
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
    get label() {
      return t`Go back`;
    },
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
        <NothingHere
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

export type StateSubject = Exclude<keyof typeof topics, 'private'>;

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
  | { cause: 'loading'; body?: JSX.Element; children?: never }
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
  'unknown-route': topics.search,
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
  const held = createSteadyMemo<T | undefined>(
    (previous) => props.subject ?? previous
  );
  return (
    <Show when={held()} keyed>
      {(item) => props.children(item, () => isEqual(props.subject, item))}
    </Show>
  );
}
