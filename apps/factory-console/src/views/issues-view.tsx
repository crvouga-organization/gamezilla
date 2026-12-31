import { Button, Card, Chip } from '@heroui/react';
import { EmptyState } from '@heroui-pro/react/empty-state';
import { Segment } from '@heroui-pro/react/segment';
import { ArrowUpRight, Inbox, Tag, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { Issue, Overview } from '../api';
import {
  extractIssueMeta,
  formatRelativeTime,
  formatUtcTimestamp,
  matches,
  sortedQueue,
} from '../board';
import { FilterInput } from '../components/filter-input';
import { PriorityChip } from '../components/status-badges';
import type { InspectableItem } from '../types';

type IssueLane = 'triage' | 'queue';

function IssueRow({
  issue,
  lane,
  busy,
  onInspect,
  onPromoteIssue,
  onRemoveIssue,
}: {
  readonly issue: Issue;
  readonly lane: IssueLane;
  readonly busy: boolean;
  readonly onInspect: (item: InspectableItem) => void;
  readonly onPromoteIssue: (issue: Issue) => void;
  readonly onRemoveIssue: (issue: Issue) => void;
}) {
  const meta = extractIssueMeta(issue);
  return (
    <div className="flex flex-col gap-3 p-4 hover:bg-surface-hover/40 transition-colors sm:flex-row sm:items-start sm:justify-between">
      <button
        type="button"
        onClick={() => onInspect({ kind: 'issue', lane, item: issue })}
        className="min-w-0 flex-1 text-left space-y-2 group"
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-xs text-muted tabular-nums">
            #{issue.number}
          </span>
          {meta.priority && <PriorityChip priority={meta.priority} />}
          {meta.domain && (
            <Chip size="sm" variant="secondary" color="default">
              {meta.domain}
            </Chip>
          )}
          {meta.source && (
            <Chip size="sm" variant="soft" color="default">
              {meta.source}
            </Chip>
          )}
          <span className="text-xs text-muted tabular-nums">
            Opened {formatRelativeTime(issue.createdAt)} ·{' '}
            {formatUtcTimestamp(issue.createdAt)}
          </span>
        </div>
        <div className="text-sm font-medium leading-relaxed text-foreground group-hover:text-accent transition-colors break-words">
          {issue.title}
        </div>
      </button>

      <div className="flex shrink-0 items-center gap-2 sm:pt-0.5">
        {lane === 'triage' ? (
          <Button
            size="sm"
            variant="primary"
            isDisabled={busy}
            onPress={() => onPromoteIssue(issue)}
          >
            <Tag size={13} />
            Mark agent-ready
          </Button>
        ) : (
          <Button
            size="sm"
            variant="danger-soft"
            isDisabled={busy}
            onPress={() => onRemoveIssue(issue)}
          >
            <Trash2 size={13} />
            Remove
          </Button>
        )}
        <a
          href={issue.url}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Open issue #${issue.number} on GitHub`}
          className="inline-flex size-8 items-center justify-center rounded-lg text-muted hover:bg-default hover:text-foreground transition-colors"
        >
          <ArrowUpRight size={14} />
        </a>
      </div>
    </div>
  );
}

function IssuesEmptyCard({
  lane,
  query,
  onClearQuery,
}: {
  readonly lane: IssueLane;
  readonly query: string;
  readonly onClearQuery: () => void;
}) {
  const title = query
    ? 'No matching issues'
    : lane === 'triage'
      ? 'Triage inbox is empty'
      : 'Agent-ready queue is empty';
  const description = query
    ? 'Try a different search term.'
    : lane === 'triage'
      ? 'All incoming findings have been triaged.'
      : 'Promote an issue from Needs Triage to queue work for the factory.';

  return (
    <Card className="border border-separator">
      <Card.Content className="p-8">
        <EmptyState size="sm">
          <EmptyState.Header>
            <EmptyState.Media variant="icon">
              {lane === 'triage' ? <Tag size={20} /> : <Inbox size={20} />}
            </EmptyState.Media>
            <EmptyState.Title>{title}</EmptyState.Title>
            <EmptyState.Description>{description}</EmptyState.Description>
          </EmptyState.Header>
          {query && (
            <EmptyState.Content>
              <Button size="sm" variant="secondary" onPress={onClearQuery}>
                Clear search
              </Button>
            </EmptyState.Content>
          )}
        </EmptyState>
      </Card.Content>
    </Card>
  );
}

export function IssuesView({
  data,
  busy,
  onInspect,
  onPromoteIssue,
  onRemoveIssue,
}: {
  readonly data: Overview;
  readonly busy: boolean;
  readonly onInspect: (item: InspectableItem) => void;
  readonly onPromoteIssue: (issue: Issue) => void;
  readonly onRemoveIssue: (issue: Issue) => void;
}) {
  const [lane, setLane] = useState<IssueLane>('triage');
  const [query, setQuery] = useState('');

  const triage = data.triage ?? [];
  const queue = sortedQueue(data.queue);
  const activeList = lane === 'triage' ? triage : queue;
  const visible = activeList.filter((issue) =>
    matches(query, issue.number, `#${issue.number}`, issue.title)
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Segment
          aria-label="Issue lane"
          size="sm"
          selectedKey={lane}
          onSelectionChange={(key) => setLane(String(key) as IssueLane)}
        >
          <Segment.Item id="triage">
            Needs Triage ({triage.length})
          </Segment.Item>
          <Segment.Item id="queue">
            Agent-Ready Queue ({queue.length})
          </Segment.Item>
        </Segment>

        <FilterInput
          ariaLabel="Search issues"
          value={query}
          onChange={setQuery}
          placeholder="Filter by issue number or title…"
          className="w-full sm:max-w-sm"
        />
      </div>

      <p className="text-sm text-muted">
        {lane === 'triage'
          ? 'Unvetted issues wait in Triage. Promoting an issue adds the agent-ready label so the next factory sweep can claim it.'
          : 'Issues in the Agent-Ready Queue are claimed in ascending order by the next available factory worker.'}
      </p>

      {visible.length === 0 ? (
        <IssuesEmptyCard
          lane={lane}
          query={query}
          onClearQuery={() => setQuery('')}
        />
      ) : (
        <Card className="border border-separator overflow-hidden">
          <div className="divide-y divide-separator">
            {visible.map((issue) => (
              <IssueRow
                key={issue.number}
                issue={issue}
                lane={lane}
                busy={busy}
                onInspect={onInspect}
                onPromoteIssue={onPromoteIssue}
                onRemoveIssue={onRemoveIssue}
              />
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
