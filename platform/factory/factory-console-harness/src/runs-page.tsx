import { Card, Table } from '@heroui/react';
import type { Overview, Run } from '@platform/factory-console-shared/overview';
import {
  filterRuns,
  type RunFilter,
  runDuration,
  runTitle,
  triggerText,
} from '@platform/factory-console-shared/runs';
import { Activity } from 'lucide-react';
import { useState } from 'react';
import {
  type Choice,
  Choices,
  Empty,
  ItemButton,
  OpenLink,
  SearchField,
  Toolbar,
  When,
} from './layout-parts';
import { RunChip } from './status-chips';
import { useConsole } from './use-console';

type Source = 'factory' | 'all';

const FILTERS: readonly Choice<RunFilter>[] = [
  { id: 'all', label: 'All' },
  { id: 'active', label: 'Active' },
  { id: 'failed', label: 'Failed' },
  { id: 'passed', label: 'Passed' },
  { id: 'other', label: 'Skipped' },
];

function RunRow({ run }: { readonly run: Run }) {
  const { now, inspect } = useConsole();
  const title = runTitle(run.title);
  const repeats =
    title.subject?.toLowerCase() === triggerText(run).toLowerCase();
  const subject = repeats ? undefined : title.subject;
  return (
    <Table.Row id={String(run.id)}>
      <Table.Cell>
        <div className="w-[14rem] sm:w-[20rem] xl:w-[26rem]">
          <ItemButton
            title={title.pipeline}
            detail={subject && <span className="truncate">{subject}</span>}
            onPress={() => inspect({ kind: 'run', item: run })}
          />
        </div>
      </Table.Cell>
      <Table.Cell>
        <RunChip run={run} />
      </Table.Cell>
      <Table.Cell>
        <span className="whitespace-nowrap text-xs text-muted">
          {triggerText(run)}
        </span>
      </Table.Cell>
      <Table.Cell>
        <When iso={run.createdAt} now={now} />
      </Table.Cell>
      <Table.Cell>
        <span className="whitespace-nowrap text-xs text-muted tabular-nums">
          {runDuration(run, now)}
        </span>
      </Table.Cell>
      <Table.Cell>
        <div className="flex justify-end">
          <OpenLink href={run.url} label="Open run" />
        </div>
      </Table.Cell>
    </Table.Row>
  );
}

function RunTable({ rows }: { readonly rows: readonly Run[] }) {
  return (
    <Table variant="secondary">
      <Table.ScrollContainer>
        <Table.Content aria-label="Runs">
          <Table.Header>
            <Table.Column id="run" isRowHeader>
              Run
            </Table.Column>
            <Table.Column id="status">Status</Table.Column>
            <Table.Column id="trigger">Trigger</Table.Column>
            <Table.Column id="started">Started</Table.Column>
            <Table.Column id="duration">Duration</Table.Column>
            <Table.Column id="open" className="text-right">
              Open
            </Table.Column>
          </Table.Header>
          <Table.Body>
            {rows.map((run) => (
              <RunRow key={run.id} run={run} />
            ))}
          </Table.Body>
        </Table.Content>
      </Table.ScrollContainer>
    </Table>
  );
}

export function RunsPage({ overview }: { readonly overview: Overview }) {
  const { runFilter, showRuns } = useConsole();
  const [source, setSource] = useState<Source>('factory');
  const [query, setQuery] = useState('');
  const sources: readonly Choice<Source>[] = [
    {
      id: 'factory',
      label: 'Factory',
      count: overview.factoryRuns?.length ?? 0,
    },
    { id: 'all', label: 'All pipelines', count: overview.runs?.length ?? 0 },
  ];
  const all = source === 'factory' ? overview.factoryRuns : overview.runs;
  const rows = filterRuns(all, runFilter, query);
  return (
    <>
      <Toolbar>
        <SearchField label="Search runs" value={query} onChange={setQuery} />
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Choices
            label="Pipeline"
            value={source}
            choices={sources}
            onChange={setSource}
          />
          <Choices
            label="Run status"
            value={runFilter}
            choices={FILTERS}
            onChange={showRuns}
          />
        </div>
      </Toolbar>
      <Card className="overflow-hidden border border-separator p-0">
        {rows.length === 0 ? (
          <Empty
            icon={Activity}
            title="No runs match"
            description="Clear the search or choose another status."
          />
        ) : (
          <RunTable rows={rows} />
        )}
      </Card>
    </>
  );
}
