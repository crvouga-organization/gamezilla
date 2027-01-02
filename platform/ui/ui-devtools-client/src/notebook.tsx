import { asLocalized } from '@platform/i18n-shared/localized-string';
import { Pane } from '@platform/ui-client/pane';
import { Spacer } from '@platform/ui-client/spacer';
import { Toolbar } from '@platform/ui-client/toolbar';
import type { CodeToken } from '@platform/ui-inspection-client/code-editor-types';
import {
  Activate,
  Command,
} from '@platform/ui-semantic-client/semantic-action';
import { Options } from '@platform/ui-semantic-client/semantic-collection';
import {
  Details,
  Narrative,
  Phrase,
} from '@platform/ui-semantic-client/semantic-content';
import { Region, Section } from '@platform/ui-semantic-client/semantic-section';
import { Setting } from '@platform/ui-semantic-client/semantic-selection';
import { Alert, Loading } from '@platform/ui-semantic-client/semantic-state';
import type { JSX } from '@solidjs/web';
import { type Accessor, For, Match, Switch } from 'solid-js';
import type { CompletionCatalog } from './query-completion';
import { QueryInput } from './query-input';

export type QueryToken = CodeToken;
export type QueryInsert = {
  insertAtCaret: (text: string) => void;
  setSql: (sql: string) => void;
};
export type CellRequest = {
  readonly cell: Accessor<{ sql: string; live: boolean }>;
  readonly index: Accessor<number>;
  readonly total: Accessor<number>;
  readonly focused: Accessor<boolean>;
  readonly onFocus: () => void;
  readonly onChangeSql: (sql: string) => void;
  readonly onToggleLive: () => void;
  readonly onMove: (dir: -1 | 1) => void;
  readonly onRemove: () => void;
  readonly onDuplicate: () => void;
  readonly onAddBelow: () => void;
  readonly onRegisterInsert: (api: QueryInsert | null) => void;
  readonly catalog: Accessor<CompletionCatalog>;
  readonly tokenize: (src: string) => readonly QueryToken[];
  readonly run: (advance: boolean) => Promise<void>;
  readonly result: JSX.Element;
};
/** Coordinate editing, execution and results for one query. */
export function QueryCell(props: CellRequest): JSX.Element {
  return (
    <Pane
      grow={false}
      card
      focused={props.focused()}
      dataSet={{ component: 'SqlCell' }}
    >
      <CellChrome
        index={props.index}
        total={props.total}
        live={() => props.cell().live}
        onRun={() => void props.run(false)}
        onToggleLive={props.onToggleLive}
        onAddBelow={props.onAddBelow}
        onRemove={props.onRemove}
        onMove={props.onMove}
        onDuplicate={props.onDuplicate}
      />
      <QueryInput {...props} />
      {props.result}
    </Pane>
  );
}

function CellStructureButtons(props: {
  readonly index: number;
  readonly total: number;
  readonly onAddBelow: () => void;
  readonly onMove: (dir: -1 | 1) => void;
  readonly onDuplicate: () => void;
  readonly onRemove: () => void;
}): JSX.Element {
  return (
    <>
      <Command intent="insert-below" label="Add below" run={props.onAddBelow} />
      <Command
        intent="move-earlier"
        label="Move up"
        disabled={props.index === 0}
        run={() => props.onMove(-1)}
      />
      <Command
        intent="move-later"
        label="Move down"
        disabled={props.index + 1 >= props.total}
        run={() => props.onMove(1)}
      />
      <Command
        intent="duplicate-cell"
        label="Duplicate"
        run={props.onDuplicate}
      />
      <Command intent="delete-cell" label="Delete cell" run={props.onRemove} />
    </>
  );
}

function CellChrome(props: {
  readonly index: Accessor<number>;
  readonly total: Accessor<number>;
  readonly live: Accessor<boolean>;
  readonly onRun: () => void;
  readonly onToggleLive: () => void;
  readonly onAddBelow: () => void;
  readonly onRemove: () => void;
  readonly onMove: (dir: -1 | 1) => void;
  readonly onDuplicate: () => void;
}): JSX.Element {
  return (
    <Toolbar edge="none" wrap aria-label={`Cell ${props.index() + 1}`}>
      <Section purpose="index">
        <Phrase purpose="measurement">{`[${props.index() + 1}]`}</Phrase>
      </Section>
      <Command intent="run-cell" label="Run cell" run={props.onRun} />
      <CellStructureButtons
        index={props.index()}
        total={props.total()}
        onAddBelow={props.onAddBelow}
        onMove={props.onMove}
        onDuplicate={props.onDuplicate}
        onRemove={props.onRemove}
      />
      <Spacer />
      <Setting
        label="Live"
        value={props.live()}
        change={() => props.onToggleLive()}
      />
    </Toolbar>
  );
}

type SqlDialect = 'postgres' | 'sqlite';
type SchemaIndex = {
  readonly tables: () => readonly {
    readonly name: string;
    readonly type: string;
  }[];
  readonly columnsByTable: () => Readonly<Record<string, readonly string[]>>;
  readonly status: () => 'loading' | 'ready' | 'error';
  readonly error: () => string | null;
};
type Operations = {
  readonly dialect: Accessor<SqlDialect>;
  readonly onRunAll: () => void;
  readonly onAddCell: () => void;
  readonly onClearResults: () => void;
  readonly onClearNotebook: () => void;
  readonly onExport: () => void;
};
type SchemaRequest = {
  readonly schema: SchemaIndex;
  readonly onInsertTable: (table: string) => void;
  readonly onInsertColumn: (column: string) => void;
};
/** Provide the operations and schema shared by a collection of queries. */
export function Notebook(
  props: Operations & SchemaRequest & { readonly children: JSX.Element }
): JSX.Element {
  return (
    <Section purpose="application" testId="sql-notebook">
      <OperationsBar {...props} />
      {props.children}
      <SchemaReference {...props} />
    </Section>
  );
}

function OperationsBar(props: Operations): JSX.Element {
  return (
    <Toolbar kind="panel" aria-label="SQL notebook">
      <Section purpose="propertyName">
        <Narrative purpose="detail">
          {`SQL notebook · ${props.dialect()} · debug writes bypass sync mutations`}
        </Narrative>
      </Section>
      <Command
        intent="run-notebook"
        label="Run all"
        run={() => props.onRunAll()}
      />
      <Command
        intent="append-cell"
        label="Add cell"
        run={() => props.onAddCell()}
      />
      <Options
        scope="notebook"
        subject="Notebook"
        name={asLocalized('Notebook menu')}
        actions={[
          {
            task: 'clear-results',
            label: 'Clear results',
            run: () => props.onClearResults(),
          },
          {
            task: 'clear-notebook',
            label: 'Clear notebook',
            run: () => props.onClearNotebook(),
          },
          {
            task: 'export',
            label: 'Copy notebook JSON',
            run: () => props.onExport(),
          },
        ]}
      />
    </Toolbar>
  );
}

function SchemaReference(props: SchemaRequest): JSX.Element {
  return (
    <Toolbar edge="top" kind="panel" aria-label="Schema">
      <Section purpose="workspace">
        <Details purpose="reference" title="Schema">
          <Region purpose="schema">
            <Switch>
              <Match when={props.schema.status() === 'loading'}>
                <Loading scope="section" caption="Loading schema…" />
              </Match>
              <Match when={props.schema.status() === 'error'}>
                <Alert severity="error">
                  {props.schema.error() ?? 'Schema error'}
                </Alert>
              </Match>
              <Match
                when={
                  props.schema.status() === 'ready' &&
                  props.schema.tables().length === 0
                }
              >
                <Narrative purpose="annotation">{'No tables yet.'}</Narrative>
              </Match>
            </Switch>
            <For each={props.schema.tables()}>
              {(t) => (
                <TableBlock
                  name={t.name}
                  type={t.type}
                  columns={() => props.schema.columnsByTable()[t.name] ?? []}
                  onInsertTable={props.onInsertTable}
                  onInsertColumn={props.onInsertColumn}
                />
              )}
            </For>
          </Region>
        </Details>
      </Section>
    </Toolbar>
  );
}

function TableBlock(props: {
  readonly name: string;
  readonly type: string;
  readonly columns: () => readonly string[];
  readonly onInsertTable: (table: string) => void;
  readonly onInsertColumn: (column: string) => void;
}): JSX.Element {
  return (
    <Section purpose="sequence">
      <Activate
        intent="insert-query"
        name={`Insert query for ${props.name}`}
        run={() => props.onInsertTable(props.name)}
      >
        <Phrase purpose="identifier" meaning="active">
          {props.name}
        </Phrase>
        <Phrase purpose="detail">{props.type}</Phrase>
      </Activate>
      <Section purpose="schema">
        <For each={props.columns()}>
          {(col) => (
            <Activate
              intent="insert-column"
              name={`Insert column ${col}`}
              run={() => props.onInsertColumn(col)}
            >
              <Phrase purpose="identifier" meaning="inactive">
                {col}
              </Phrase>
            </Activate>
          )}
        </For>
      </Section>
    </Section>
  );
}
