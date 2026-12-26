import { ScreenKeyContext } from '@platform/ui-client/scroll';
import { Entry } from '@platform/ui-semantic-client/semantic-collection';
import {
  type Topic,
  Topics,
} from '@platform/ui-semantic-client/semantic-section';
import { Activity } from '@platform/ui-semantic-client/semantic-session';
import { Empty } from '@platform/ui-semantic-client/semantic-state';
import type { JSX } from '@solidjs/web';
import { createUniqueId, Show } from 'solid-js';

/** Mount once above list/detail switches. Fresh visits and other games start at the top. */
export function GameListVisit(props: {
  gameId: string;
  children: JSX.Element;
}): JSX.Element {
  const visit = createUniqueId();
  return (
    <ScreenKeyContext value={() => JSON.stringify([visit, props.gameId])}>
      {props.children}
    </ScreenKeyContext>
  );
}

/** The host owns Back. Keep the selection above this page when opening another screen. */
export function GameListPage(props: {
  kind: 'history' | 'standings' | 'tournaments';
  scope: string;
  title: JSX.Element;
  description?: JSX.Element;
  actions?: JSX.Element;
  children: JSX.Element;
}): JSX.Element {
  return (
    <Activity
      purpose="records"
      route="game-history"
      recordId={JSON.stringify([props.kind, props.scope])}
      title={props.title}
      description={props.description}
      actions={props.actions}
      dataSet={
        props.kind === 'history'
          ? { component: 'GameHistoryScreen' }
          : undefined
      }
    >
      {props.children}
    </Activity>
  );
}

/** Use within a collection or a virtualized RecordList. Static scores have no activation target. */
export function GameListRow(props: {
  title: JSX.Element;
  description?: JSX.Element;
  value?: JSX.Element;
  badge?: JSX.Element;
  testId: string;
  open?: () => void;
}): JSX.Element {
  return (
    <Show
      when={props.open}
      fallback={
        <Entry
          behavior="read"
          title={props.title}
          description={props.description}
          value={props.value}
          valueKind="details"
          control={props.badge}
          dataSet={{ testid: props.testId }}
        />
      }
    >
      {(open) => (
        <Entry
          behavior="open"
          title={props.title}
          description={props.description}
          value={props.value}
          valueKind="details"
          control={props.badge}
          dataSet={{ testid: props.testId }}
          run={() => open()()}
        />
      )}
    </Show>
  );
}

export function GameListFilter<K extends string>(props: {
  label: string;
  testId: string;
  topics: readonly Topic<K>[];
  current: K;
  choose: (value: K) => void;
  children: (value: K) => JSX.Element;
}): JSX.Element {
  return <Topics<K> purpose="sections" {...props} />;
}

/** Only replace the list on an initial read. Keep existing rows during pagination. */
export function GameListEmpty(props: {
  title: JSX.Element;
  body: JSX.Element;
  pending?: boolean;
  failure?: { title: string; retry: () => void; offline?: boolean } | undefined;
  action?: { label: JSX.Element; onClick: () => void } | undefined;
  testId?: string;
}): JSX.Element {
  return (
    <Empty
      scope="section"
      subject="history"
      announce
      read={{ pending: !!props.pending, failure: props.failure }}
      title={props.title}
      body={props.body}
      action={props.action}
      dataSet={props.testId ? { testid: props.testId } : undefined}
    />
  );
}
