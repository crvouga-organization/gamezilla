import { asLocalized } from '@platform/i18n-shared/localized-string';
import { Inspection } from '@platform/ui-devtools-client/inspector';
import { Options } from '@platform/ui-semantic-client/semantic-collection';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import {
  Section,
  Supplementary,
} from '@platform/ui-semantic-client/semantic-section';
import { Alert } from '@platform/ui-semantic-client/semantic-state';

import type { JSX } from '@solidjs/web';
import { createSignal, For, Show } from 'solid-js';
import { writeClipboard } from './copy-to-clipboard';
import type { SqlStatementResult } from './run-sql-cell';
import { formatProductHarnessDbCell } from './sql-schema-query';

export function SqlCellResults(props: {
  readonly results: () => readonly SqlStatementResult[];
  readonly elapsedMs: () => number;
  readonly error: () => string | null;
}): JSX.Element {
  const [collapsed, setCollapsed] = createSignal(false);
  return (
    <Show
      when={props.error() == null}
      fallback={
        <Section purpose="query">
          <Alert severity="error">{props.error()}</Alert>
        </Section>
      }
    >
      <Show when={props.results().length > 0}>
        <Supplementary subject="results">
          <ResultsHeader
            results={props.results}
            elapsedMs={props.elapsedMs}
            collapsed={collapsed}
            onToggle={() => setCollapsed((v) => !v)}
          />
          <Show when={!collapsed()}>
            <ResultsList results={props.results} />
          </Show>
        </Supplementary>
      </Show>
    </Show>
  );
}

function ResultsHeader(props: {
  readonly results: () => readonly SqlStatementResult[];
  readonly elapsedMs: () => number;
  readonly collapsed: () => boolean;
  readonly onToggle: () => void;
}): JSX.Element {
  const status = () => summarize(props.results(), props.elapsedMs());
  return (
    <Section purpose="queryActions">
      <Section purpose="propertyName">
        <Narrative purpose="measurement">{status()}</Narrative>
      </Section>
      <Options
        scope="notebook"
        subject="Results"
        name={asLocalized('Result actions')}
        actions={[
          {
            task: 'toggle',
            label: props.collapsed() ? 'Expand results' : 'Collapse results',
            run: props.onToggle,
          },
          {
            task: 'json',
            label: 'Copy as JSON',
            run: () => {
              void writeClipboard(JSON.stringify(props.results(), null, 2));
            },
          },
          {
            task: 'csv',
            label: 'Copy as CSV',
            run: () => {
              void writeClipboard(resultsToCsv(props.results()));
            },
          },
        ]}
      />
    </Section>
  );
}

function ResultsList(props: {
  readonly results: () => readonly SqlStatementResult[];
}): JSX.Element {
  return (
    <Show when={props.results().length > 0}>
      <For each={props.results()}>
        {(result, index) => <StatementResult result={result} index={index()} />}
      </For>
    </Show>
  );
}

function StatementResult(props: {
  readonly result: SqlStatementResult;
  readonly index: number;
}): JSX.Element {
  return (
    <Show
      when={props.result.kind === 'rows' ? props.result : null}
      fallback={
        <Section purpose="query">
          <Narrative purpose="measurement" meaning="success">
            {changesLabel(props.result, props.index)}
          </Narrative>
        </Section>
      }
    >
      {(rows) => <RowsResult result={rows()} index={props.index} />}
    </Show>
  );
}

function RowsResult(props: {
  readonly result: Extract<SqlStatementResult, { kind: 'rows' }>;
  readonly index: number;
}): JSX.Element {
  return (
    <Section purpose="queryResult">
      <Narrative purpose="measurement">
        {rowsLabel(props.result, props.index)}
      </Narrative>
      <Inspection
        subject="query"
        fields={props.result.columns}
        records={props.result.rows}
        identify={props.index}
        describe={formatProductHarnessDbCell}
        empty="0 rows"
      />
    </Section>
  );
}

function changesLabel(result: SqlStatementResult, index: number): string {
  const changes = result.kind === 'changes' ? result.changes : 0;
  return `#${index + 1} · ${changes} change${changes === 1 ? '' : 's'}`;
}

function rowsLabel(
  result: Extract<SqlStatementResult, { kind: 'rows' }>,
  index: number
): string {
  const count = result.rows.length;
  const note = result.truncated ? ` (truncated at ${count})` : '';
  return `#${index + 1} · ${count} row${count === 1 ? '' : 's'}${note}`;
}

function summarize(
  results: readonly SqlStatementResult[],
  elapsedMs: number
): string {
  let rows = 0;
  let changes = 0;
  for (const r of results) {
    if (r.kind === 'rows') rows += r.rows.length;
    else changes += r.changes;
  }
  const parts: string[] = [];
  if (rows > 0) parts.push(`${rows} row${rows === 1 ? '' : 's'}`);
  if (changes > 0) parts.push(`${changes} change${changes === 1 ? '' : 's'}`);
  if (parts.length === 0) parts.push('ok');
  parts.push(`${elapsedMs} ms`);
  return parts.join(' · ');
}

function resultsToCsv(results: readonly SqlStatementResult[]): string {
  const blocks: string[] = [];
  for (const r of results) {
    if (r.kind !== 'rows') {
      blocks.push(`changes,${r.changes}`);
      continue;
    }
    const cols = r.columns;
    blocks.push(cols.map(csvEscape).join(','));
    for (const row of r.rows) {
      blocks.push(
        cols.map((c) => csvEscape(formatProductHarnessDbCell(row[c]))).join(',')
      );
    }
  }
  return blocks.join('\n');
}

function csvEscape(value: string): string {
  if (/[",\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}
