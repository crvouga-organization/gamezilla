import type { EmptyStateAction } from '@pkgs/ui-root-client-ts/empty-state';
import {
  ErrorState,
  type ErrorStateProps,
  type ErrorStateRecovery,
} from '@pkgs/ui-root-client-ts/error-state';
import {
  ClockIcon,
  WifiOffIcon,
  XIcon,
} from '@pkgs/ui-root-client-ts/icons-opening';
import { GamesArt } from '@pkgs/ui-root-client-ts/illustration-nav';
import { Main } from '@pkgs/ui-root-client-ts/landmarks';
import {
  StateBlock,
  StateBlockActions,
  StateBlockIcon,
} from '@pkgs/ui-root-client-ts/state-block';
import type { JSX } from '@solidjs/web';
import { type Accessor, createSignal, Show } from 'solid-js';
import { statePolicy } from './content-policy';
import { Heading, lazyUiComponent, Narrative } from './semantic-content';
import { Region, Section } from './semantic-section';
import { Empty, Loading, type ScopedState } from './state-loading-empty';
import { SearchArt, type StateSubject, stateTopics } from './state-subjects';
import type { Tracking } from './structure-policy';

const ActionNotice = /* @__PURE__ */ lazyUiComponent(() =>
  import('@pkgs/ui-root-client-ts/action-notice').then((m) => m.ActionNotice)
);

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
      icon={props.cause === undefined ? undefined : stateTopics[props.cause]}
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
        icon={stateTopics[props.denial.subject]}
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
