import { asLocalized } from '@platform/i18n-shared/localized-string';
import { Inspection } from '@platform/ui-devtools-client/inspector';
import {
  type Option,
  Options,
} from '@platform/ui-semantic-client/semantic-collection';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import {
  Section,
  Supplementary,
} from '@platform/ui-semantic-client/semantic-section';
import { Alert } from '@platform/ui-semantic-client/semantic-state';

import type { JSX } from '@solidjs/web';
import { createSignal, For, Show } from 'solid-js';
import { useCopyToClipboard } from './copy-to-clipboard';
import type { SqlStatementResult } from './run-sql-cell';
import { formatProductHarnessDbCell } from './sql-schema-query';

export function SqlCellResults(props: {
  readonly results: () => readonly SqlStatementResult[];
  readonly elapsedMs: () => number;
  readonly error: () => string | null;
}): JSX.Element {
  const [collapsed, setCollapsed] = createSignal(false);
  const hasDetails = () => {
    const results = props.results();
    const first = results[0];
    return (
      results.length > 1 || (first?.kind === 'rows' && first.rows.length > 0)
    );
  };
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
            expandable={hasDetails()}
            collapsed={collapsed}
            onToggle={() => setCollapsed((v) => !v)}
          />
          <Show when={hasDetails() && !collapsed()}>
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
  readonly expandable: boolean;
  readonly collapsed: () => boolean;
  readonly onToggle: () => void;
}): JSX.Element {
  const copyJson = useCopyToClipboard('results as JSON', () =>
    JSON.stringify(props.results(), null, 2)
  );
  const copyCsv = useCopyToClipboard('results as CSV', () =>
    resultsToCsv(props.results())
  );
  const status = () => {
    const results = props.results();
    const description =
      results.length > 1 && !props.collapsed()
        ? `${results.length} statements`
        : summarize(results);
    return `${description} · ${props.elapsedMs()} ms`;
  };
  const toggle = (): Option[] =>
    props.expandable
      ? [
          {
            task: 'toggle',
            label: props.collapsed() ? 'Expand results' : 'Collapse results',
            run: props.onToggle,
          },
        ]
      : [];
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
          ...toggle(),
          { task: 'json', label: 'Copy as JSON', run: copyJson },
          { task: 'csv', label: 'Copy as CSV', run: copyCsv },
        ]}
      />
    </Section>
  );
}

function ResultsList(props: {
  readonly results: () => readonly SqlStatementResult[];
}): JSX.Element {
  return (
    <For each={props.results()}>
      {(result, index) => (
        <Section purpose="queryResult">
          <Show when={props.results().length > 1}>
            <Narrative
              purpose="measurement"
              meaning={result.kind === 'changes' ? 'success' : undefined}
            >
              {`#${index() + 1} · ${summarize([result])}`}
            </Narrative>
          </Show>
          <Show
            when={
              result.kind === 'rows' && result.rows.length > 0 ? result : null
            }
          >
            {(rows) => (
              <Inspection
                subject="query"
                fields={rows().columns}
                records={rows().rows}
                identify={index()}
                describe={formatProductHarnessDbCell}
                empty="No columns"
              />
            )}
          </Show>
        </Section>
      )}
    </For>
  );
}

function summarize(results: readonly SqlStatementResult[]): string {
  let rows: number | undefined;
  let changes: number | undefined;
  let truncated = false;
  for (const result of results) {
    if (result.kind === 'rows') {
      rows = (rows ?? 0) + result.rows.length;
      truncated ||= result.truncated;
    } else {
      changes = (changes ?? 0) + result.changes;
    }
  }
  const parts: string[] = [];
  if (rows !== undefined)
    parts.push(
      `${rows} row${rows === 1 ? '' : 's'}${truncated ? ' (truncated)' : ''}`
    );
  if (changes !== undefined)
    parts.push(`${changes} change${changes === 1 ? '' : 's'}`);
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
