// @io-wall-ok locale

import {
  CodeIcon,
  DatabaseIcon,
  PaintbrushIcon,
  RadioIcon,
  ShuffleIcon,
  TerminalIcon,
} from '@platform/ui-client/icons';
import { LogLine } from '@platform/ui-client/log-line';
import { createMemoryPageLoader } from '@platform/ui-devtools-shared/create-memory-page-loader';
import type { DataTableColumn } from '@platform/ui-devtools-shared/data-table-types';
import { EmbeddedFrame } from '@platform/ui-inspection-client/embedded-frame';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Region, Section } from '@platform/ui-semantic-client/semantic-section';
import { Empty } from '@platform/ui-semantic-client/semantic-state';
import type { JSX } from '@solidjs/web';
import { createMemo, For, onCleanup, Show } from 'solid-js';
import { DataTable } from './data-table/index';
import { JsonView } from './json-view/index';
import { TabStrip } from './tab-strip/index';

const sections = {
  ui: PaintbrushIcon,
  db: DatabaseIcon,
  events: RadioIcon,
  commands: TerminalIcon,
  topics: CodeIcon,
  routes: ShuffleIcon,
};
type Investigation = keyof typeof sections;
type InvestigationProps = {
  name: string;
  available: readonly Investigation[];
  describe: (view: Investigation) => string;
  current: Investigation;
  visit: (view: Investigation) => void;
};
/** Organize the available investigations and report a change of task. */
export function Investigations(props: InvestigationProps): JSX.Element {
  const tasks = createMemo(() =>
    props.available.map((id) => ({
      id,
      label: props.describe(id),
      icon: sections[id],
    }))
  );
  function select(id: string) {
    const view = props.available.find((value) => value === id);
    if (view !== undefined) props.visit(view);
  }
  return (
    <TabStrip
      aria-label={props.name}
      items={tasks()}
      selectedId={props.current}
      onSelect={select}
    />
  );
}

type Query = {
  subject: 'query';
  fields: readonly string[];
  records: readonly Record<string, unknown>[];
  identify: number;
  describe: (value: unknown) => string;
  empty: string;
};

function QueryRecords(props: { query: Query }): JSX.Element {
  const fields = createMemo((): DataTableColumn<Record<string, unknown>>[] =>
    props.query.fields.map((field) => ({
      id: field,
      header: field,
      width: 120,
      sortable: true,
      getValue: (row) => props.query.describe(row[field]),
    }))
  );
  const load = createMemoryPageLoader(() => props.query.records);
  return (
    <Show
      when={props.query.fields.length > 0}
      fallback={<Narrative purpose="annotation">{props.query.empty}</Narrative>}
    >
      <Region purpose="results">
        <DataTable
          columns={fields()}
          loadPage={load}
          getRowId={(_row, i) => String(props.query.identify) + '-' + String(i)}
          sourceKey={JSON.stringify([
            props.query.identify,
            props.query.records.length,
            props.query.fields,
          ])}
          pageSize={50}
          emptyTitle={props.query.empty}
          density="compact"
        />
      </Region>
    </Show>
  );
}

type InspectionProps =
  | Query
  | { subject: 'roster' | 'entries' | 'snapshot'; value: unknown };
/** Describe the subject being inspected and the operations available for it. */
export function Inspection(props: InspectionProps): JSX.Element {
  return (
    <Show
      when={props.subject === 'query' && props}
      fallback={
        <Show when={props.subject !== 'query' && props}>
          {(source) => (
            <JsonView
              value={source().value}
              initialExpandDepth={source().subject === 'roster' ? 1 : 2}
            />
          )}
        </Show>
      }
    >
      {(query) => <QueryRecords query={query()} />}
    </Show>
  );
}

type EventEntry = {
  readonly at: number;
  readonly msg: string;
  readonly level: 'info' | 'warn' | 'error' | 'debug';
};
/** Present recorded events newest first without modifying the caller's sequence. */
export function EventHistory(props: {
  readonly entries: readonly EventEntry[];
}): JSX.Element {
  const newestFirst = () => [...props.entries].reverse();

  return (
    <Show
      when={props.entries.length > 0}
      fallback={
        <Section purpose="unavailable">
          <Empty
            scope="section"
            title="No logs yet"
            body="HTTP traffic for this node will appear here."
          />
        </Section>
      }
    >
      <Region purpose="log">
        <For each={newestFirst()}>
          {(entry) => (
            <LogLine
              level={entry.level}
              time={formatTime(entry.at)}
              message={entry.msg}
            />
          )}
        </For>
      </Region>
    </Show>
  );
}

function formatTime(at: number): string {
  const d = new Date(at);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  const ms = String(d.getMilliseconds()).padStart(3, '0');
  return `${hh}:${mm}:${ss}.${ms}`;
}

type SessionRequest = { readonly name: string } & (
  | { readonly source: 'remote'; readonly url: string }
  | { readonly source: 'actor'; readonly children: JSX.Element }
  | {
      readonly source: 'emulator';
      readonly connect:
        | string
        | (() => {
            readonly element: JSX.Element;
            readonly dispose: () => void;
          });
    }
);
/** Inspect a local session or connect to the supplied remote session. */
export function InspectSession(props: SessionRequest): JSX.Element {
  const content = createMemo(() => {
    if (props.source === 'remote')
      return <EmbeddedFrame title={props.name} src={props.url} />;
    if (props.source === 'actor')
      return <EmbeddedFrame title={props.name}>{props.children}</EmbeddedFrame>;
    const open = props.connect;
    if (typeof open === 'string')
      return <EmbeddedFrame title={props.name} src={open} />;
    const session = open();
    onCleanup(session.dispose);
    return <EmbeddedFrame title={props.name}>{session.element}</EmbeddedFrame>;
  });
  return <>{content()}</>;
}
