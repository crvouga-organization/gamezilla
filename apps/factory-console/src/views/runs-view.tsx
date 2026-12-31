import { Button, Card, Chip, Table, Tooltip } from '@heroui/react';
import { EmptyState } from '@heroui-pro/react/empty-state';
import { Segment } from '@heroui-pro/react/segment';
import {
  Activity,
  ArrowUpRight,
  CircleCheck,
  CircleX,
  Clock,
  LoaderCircle,
} from 'lucide-react';
import { useState } from 'react';
import type { Overview } from '../api';
import {
  bucketRuns,
  filterRuns,
  formatDuration,
  formatRelativeTime,
  formatUtcTimestamp,
  isRunActive,
  parseRunTitle,
  type RunStatusFilter,
} from '../board';
import { FilterInput } from '../components/filter-input';
import { RunStatusChip } from '../components/status-badges';
import type { InspectableItem } from '../types';

type RunSource = 'all' | 'factory';

export function RunsView({
  data,
  statusFilter,
  onStatusFilterChange,
  onInspect,
}: {
  readonly data: Overview;
  readonly statusFilter: RunStatusFilter;
  readonly onStatusFilterChange: (next: RunStatusFilter) => void;
  readonly onInspect: (item: InspectableItem) => void;
}) {
  const [source, setSource] = useState<RunSource>('all');
  const [query, setQuery] = useState('');

  const dataset =
    source === 'factory' ? (data.factoryRuns ?? []) : (data.runs ?? []);
  const buckets = bucketRuns(dataset);
  const activeCount = buckets.running.length + buckets.waiting.length;
  const rows = filterRuns(dataset, statusFilter, query);

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <Segment
            aria-label="Workflow run source"
            size="sm"
            selectedKey={source}
            onSelectionChange={(key) => setSource(String(key) as RunSource)}
          >
            <Segment.Item id="all">
              All Workflows ({data.runs?.length ?? 0})
            </Segment.Item>
            <Segment.Item id="factory">
              Factory Sweeps ({data.factoryRuns?.length ?? 0})
            </Segment.Item>
          </Segment>

          <Segment
            aria-label="Filter workflow runs by status"
            size="sm"
            selectedKey={statusFilter}
            onSelectionChange={(key) =>
              onStatusFilterChange(String(key) as RunStatusFilter)
            }
          >
            <Segment.Item id="all">All</Segment.Item>
            <Segment.Item id="active">Active ({activeCount})</Segment.Item>
            <Segment.Item id="failed">
              Failed ({buckets.failed.length})
            </Segment.Item>
            <Segment.Item id="success">
              Passed ({buckets.success.length})
            </Segment.Item>
          </Segment>
        </div>

        <FilterInput
          ariaLabel="Search workflow runs"
          value={query}
          onChange={setQuery}
          placeholder="Filter workflow or event…"
          className="w-full lg:max-w-xs"
        />
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Chip size="sm" variant="soft" color="warning" className="tabular-nums">
          <Clock size={12} />
          Waiting: {buckets.waiting.length}
        </Chip>
        <Chip size="sm" variant="soft" color="accent" className="tabular-nums">
          <LoaderCircle
            size={12}
            className={buckets.running.length > 0 ? 'animate-spin' : ''}
          />
          Running: {buckets.running.length}
        </Chip>
        <Chip size="sm" variant="soft" color="success" className="tabular-nums">
          <CircleCheck size={12} />
          Passed: {buckets.success.length}
        </Chip>
        <Chip size="sm" variant="soft" color="danger" className="tabular-nums">
          <CircleX size={12} />
          Failed: {buckets.failed.length}
        </Chip>
      </div>

      <Card className="border border-separator overflow-hidden">
        {rows.length === 0 ? (
          <Card.Content className="p-8">
            <EmptyState size="sm">
              <EmptyState.Header>
                <EmptyState.Media variant="icon">
                  <Activity size={20} />
                </EmptyState.Media>
                <EmptyState.Title>No matching workflow runs</EmptyState.Title>
                <EmptyState.Description>
                  {query || statusFilter !== 'all'
                    ? 'Adjust the status filter or search query to see other runs.'
                    : 'No runs recorded yet.'}
                </EmptyState.Description>
              </EmptyState.Header>
              {(query || statusFilter !== 'all') && (
                <EmptyState.Content>
                  <Button
                    size="sm"
                    variant="secondary"
                    onPress={() => {
                      setQuery('');
                      onStatusFilterChange('all');
                    }}
                  >
                    Show all runs
                  </Button>
                </EmptyState.Content>
              )}
            </EmptyState>
          </Card.Content>
        ) : (
          <Table variant="secondary">
            <Table.ScrollContainer>
              <Table.Content aria-label="GitHub Actions workflow runs">
                <Table.Header>
                  <Table.Column id="workflow" isRowHeader>
                    Workflow
                  </Table.Column>
                  <Table.Column id="status">Status</Table.Column>
                  <Table.Column id="event">Trigger</Table.Column>
                  <Table.Column id="duration">Duration</Table.Column>
                  <Table.Column id="started">Started</Table.Column>
                  <Table.Column id="link" className="text-right">
                    GitHub
                  </Table.Column>
                </Table.Header>
                <Table.Body>
                  {rows.map((run) => {
                    const parsed = parseRunTitle(run.displayTitle);
                    const active = isRunActive(run);
                    return (
                      <Table.Row
                        key={run.databaseId}
                        id={String(run.databaseId)}
                      >
                        <Table.Cell>
                          <button
                            type="button"
                            onClick={() =>
                              onInspect({ kind: 'run', item: run })
                            }
                            className="group flex flex-col gap-0.5 text-left max-w-md"
                          >
                            <span className="truncate text-sm font-medium text-foreground group-hover:text-accent transition-colors">
                              {parsed.workflow}
                            </span>
                            {parsed.subject && (
                              <span className="truncate text-xs text-muted">
                                {parsed.subject}
                              </span>
                            )}
                          </button>
                        </Table.Cell>
                        <Table.Cell>
                          <RunStatusChip run={run} />
                        </Table.Cell>
                        <Table.Cell>
                          <Chip size="sm" variant="secondary" color="default">
                            <span className="font-mono text-xs">
                              {run.event}
                            </span>
                          </Chip>
                        </Table.Cell>
                        <Table.Cell>
                          <span className="font-mono text-xs text-muted tabular-nums whitespace-nowrap">
                            {formatDuration(
                              run.createdAt,
                              run.updatedAt,
                              Date.now(),
                              active
                            )}
                          </span>
                        </Table.Cell>
                        <Table.Cell>
                          <Tooltip delay={300}>
                            <Tooltip.Trigger>
                              <span className="text-xs text-muted tabular-nums whitespace-nowrap">
                                {formatRelativeTime(run.createdAt)}
                              </span>
                            </Tooltip.Trigger>
                            <Tooltip.Content>
                              {formatUtcTimestamp(run.createdAt)}
                            </Tooltip.Content>
                          </Tooltip>
                        </Table.Cell>
                        <Table.Cell className="text-right">
                          <a
                            href={run.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium text-muted hover:bg-default hover:text-foreground transition-colors"
                          >
                            Logs
                            <ArrowUpRight size={12} />
                          </a>
                        </Table.Cell>
                      </Table.Row>
                    );
                  })}
                </Table.Body>
              </Table.Content>
            </Table.ScrollContainer>
          </Table>
        )}
      </Card>
    </div>
  );
}
