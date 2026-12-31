import { Button, Card, Table, Tooltip } from '@heroui/react';
import { EmptyState } from '@heroui-pro/react/empty-state';
import { Segment } from '@heroui-pro/react/segment';
import {
  ArrowUpRight,
  GitBranch,
  GitPullRequest,
  Lock,
  LockOpen,
} from 'lucide-react';
import { useState } from 'react';
import type { Overview, Pull } from '../api';
import {
  filterPulls,
  formatRelativeTime,
  formatUtcTimestamp,
  isArmed,
  isFactoryPull,
  type PullFilter,
} from '../board';
import { FilterInput } from '../components/filter-input';
import { AutoMergeChip, PullOriginChip } from '../components/status-badges';
import type { InspectableItem } from '../types';

export function MergeLaneView({
  data,
  busy,
  onInspect,
  onToggleArm,
}: {
  readonly data: Overview;
  readonly busy: boolean;
  readonly onInspect: (item: InspectableItem) => void;
  readonly onToggleArm: (pull: Pull) => void;
}) {
  const [filter, setFilter] = useState<PullFilter>('all');
  const [query, setQuery] = useState('');

  const allPulls = data.pulls ?? [];
  const armedCount = allPulls.filter(isArmed).length;
  const factoryCount = allPulls.filter(isFactoryPull).length;
  const rows = filterPulls(allPulls, filter, query);

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <FilterInput
          ariaLabel="Search pull requests"
          value={query}
          onChange={setQuery}
          placeholder="Search PR number, title, or branch…"
          className="w-full lg:max-w-sm"
        />

        <div className="overflow-x-auto">
          <Segment
            aria-label="Filter pull requests"
            size="sm"
            selectedKey={filter}
            onSelectionChange={(key) => setFilter(String(key) as PullFilter)}
          >
            <Segment.Item id="all">All ({allPulls.length})</Segment.Item>
            <Segment.Item id="armed">Armed ({armedCount})</Segment.Item>
            <Segment.Item id="unarmed">
              Unarmed ({allPulls.length - armedCount})
            </Segment.Item>
            <Segment.Item id="factory">Factory ({factoryCount})</Segment.Item>
            <Segment.Item id="human">
              Human ({allPulls.length - factoryCount})
            </Segment.Item>
          </Segment>
        </div>
      </div>

      <Card className="border border-separator overflow-hidden">
        {rows.length === 0 ? (
          <Card.Content className="p-8">
            <EmptyState size="sm">
              <EmptyState.Header>
                <EmptyState.Media variant="icon">
                  <GitPullRequest size={20} />
                </EmptyState.Media>
                <EmptyState.Title>No matching pull requests</EmptyState.Title>
                <EmptyState.Description>
                  {query || filter !== 'all'
                    ? 'Try clearing your search or switching the filter.'
                    : 'No open pull requests in this repository.'}
                </EmptyState.Description>
              </EmptyState.Header>
              {(query || filter !== 'all') && (
                <EmptyState.Content>
                  <Button
                    size="sm"
                    variant="secondary"
                    onPress={() => {
                      setQuery('');
                      setFilter('all');
                    }}
                  >
                    Reset filters
                  </Button>
                </EmptyState.Content>
              )}
            </EmptyState>
          </Card.Content>
        ) : (
          <Table variant="secondary">
            <Table.ScrollContainer>
              <Table.Content aria-label="Open pull requests">
                <Table.Header>
                  <Table.Column id="pr" isRowHeader>
                    Pull Request
                  </Table.Column>
                  <Table.Column id="origin">Origin</Table.Column>
                  <Table.Column id="merge">Auto-merge</Table.Column>
                  <Table.Column id="age">Opened</Table.Column>
                  <Table.Column id="actions" className="text-right">
                    Actions
                  </Table.Column>
                </Table.Header>
                <Table.Body>
                  {rows.map((pull) => {
                    const armed = isArmed(pull);
                    return (
                      <Table.Row key={pull.number} id={String(pull.number)}>
                        <Table.Cell>
                          <button
                            type="button"
                            onClick={() =>
                              onInspect({ kind: 'pull', item: pull })
                            }
                            className="group flex flex-col gap-1 text-left max-w-xl"
                          >
                            <div className="flex items-baseline gap-2 min-w-0">
                              <span className="font-mono text-xs text-muted shrink-0 tabular-nums">
                                #{pull.number}
                              </span>
                              <span className="truncate text-sm font-medium text-foreground group-hover:text-accent transition-colors">
                                {pull.title}
                              </span>
                            </div>
                            <span className="inline-flex items-center gap-1 truncate font-mono text-xs text-muted">
                              <GitBranch size={11} className="shrink-0" />
                              <span className="truncate">
                                {pull.headRefName}
                              </span>
                            </span>
                          </button>
                        </Table.Cell>
                        <Table.Cell>
                          <PullOriginChip pull={pull} />
                        </Table.Cell>
                        <Table.Cell>
                          <AutoMergeChip pull={pull} />
                        </Table.Cell>
                        <Table.Cell>
                          <Tooltip delay={300}>
                            <Tooltip.Trigger>
                              <span className="text-xs text-muted tabular-nums whitespace-nowrap">
                                {formatRelativeTime(pull.createdAt)}
                              </span>
                            </Tooltip.Trigger>
                            <Tooltip.Content>
                              {formatUtcTimestamp(pull.createdAt)}
                            </Tooltip.Content>
                          </Tooltip>
                        </Table.Cell>
                        <Table.Cell>
                          <div className="flex items-center justify-end gap-1.5">
                            <Button
                              size="sm"
                              variant={armed ? 'danger-soft' : 'secondary'}
                              isDisabled={busy}
                              onPress={() => onToggleArm(pull)}
                            >
                              {armed ? (
                                <LockOpen size={13} />
                              ) : (
                                <Lock size={13} />
                              )}
                              {armed ? 'Disarm' : 'Arm'}
                            </Button>
                            <Tooltip delay={300}>
                              <Tooltip.Trigger>
                                <a
                                  href={pull.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  aria-label={`Open PR #${pull.number} on GitHub`}
                                  className="inline-flex size-8 items-center justify-center rounded-lg text-muted hover:bg-default hover:text-foreground transition-colors"
                                >
                                  <ArrowUpRight size={14} />
                                </a>
                              </Tooltip.Trigger>
                              <Tooltip.Content>Open on GitHub</Tooltip.Content>
                            </Tooltip>
                          </div>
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
