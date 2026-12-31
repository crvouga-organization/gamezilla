import { Button, Chip } from '@heroui/react';
import { EmptyState } from '@heroui-pro/react/empty-state';
import { Kanban } from '@heroui-pro/react/kanban';
import { Segment } from '@heroui-pro/react/segment';
import {
  GitBranch,
  GitPullRequest,
  Inbox,
  Lock,
  LockOpen,
  Tag,
  Trash2,
} from 'lucide-react';
import { type ReactNode, useState } from 'react';
import type { Issue, Overview, Pull } from '../api';
import {
  extractIssueMeta,
  formatRelativeTime,
  isArmed,
  isFactoryPull,
  matches,
  type PullOriginFilter,
  sortedQueue,
} from '../board';
import { FilterInput } from '../components/filter-input';
import { PriorityChip, PullOriginChip } from '../components/status-badges';
import type { InspectableItem } from '../types';

function KanbanIssueCard({
  issue,
  lane,
  busy,
  onInspect,
  onPromote,
  onRemove,
}: {
  readonly issue: Issue;
  readonly lane: 'queue' | 'triage';
  readonly busy: boolean;
  readonly onInspect: (item: InspectableItem) => void;
  readonly onPromote: (issue: Issue) => void;
  readonly onRemove: (issue: Issue) => void;
}) {
  const meta = extractIssueMeta(issue);
  return (
    <div className="space-y-2.5">
      <button
        type="button"
        onClick={() => onInspect({ kind: 'issue', lane, item: issue })}
        className="w-full text-left space-y-1.5 group"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-xs text-muted tabular-nums">
            #{issue.number}
          </span>
          <span className="text-xs text-muted tabular-nums">
            {formatRelativeTime(issue.createdAt)}
          </span>
        </div>
        <div className="line-clamp-2 text-sm font-medium leading-snug text-foreground group-hover:text-accent transition-colors">
          {issue.title}
        </div>
      </button>

      {(meta.priority || meta.domain) && (
        <div className="flex flex-wrap items-center gap-1.5">
          {meta.priority && <PriorityChip priority={meta.priority} />}
          {meta.domain && (
            <Chip size="sm" variant="secondary" color="default">
              {meta.domain}
            </Chip>
          )}
        </div>
      )}

      <div className="flex items-center justify-end pt-1 border-t border-separator/70">
        {lane === 'triage' ? (
          <Button
            size="sm"
            variant="secondary"
            isDisabled={busy}
            onPress={() => onPromote(issue)}
          >
            <Tag size={13} />
            Promote
          </Button>
        ) : (
          <Button
            size="sm"
            variant="ghost"
            isDisabled={busy}
            onPress={() => onRemove(issue)}
            className="text-muted hover:text-danger"
          >
            <Trash2 size={13} />
            Dequeue
          </Button>
        )}
      </div>
    </div>
  );
}

function KanbanPullCard({
  pull,
  busy,
  onInspect,
  onToggleArm,
}: {
  readonly pull: Pull;
  readonly busy: boolean;
  readonly onInspect: (item: InspectableItem) => void;
  readonly onToggleArm: (pull: Pull) => void;
}) {
  const armed = isArmed(pull);
  return (
    <div className="space-y-2.5">
      <button
        type="button"
        onClick={() => onInspect({ kind: 'pull', item: pull })}
        className="w-full text-left space-y-1.5 group"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-xs text-muted tabular-nums">
            #{pull.number}
          </span>
          <span className="text-xs text-muted tabular-nums">
            {formatRelativeTime(pull.createdAt)}
          </span>
        </div>
        <div className="line-clamp-2 text-sm font-medium leading-snug text-foreground group-hover:text-accent transition-colors">
          {pull.title}
        </div>
      </button>

      <div className="flex items-center gap-1.5 min-w-0">
        <PullOriginChip pull={pull} />
        <span className="inline-flex min-w-0 items-center gap-1 truncate font-mono text-xs text-muted">
          <GitBranch size={11} className="shrink-0" />
          <span className="truncate">{pull.headRefName}</span>
        </span>
      </div>

      <div className="flex items-center justify-end pt-1 border-t border-separator/70">
        <Button
          size="sm"
          variant={armed ? 'ghost' : 'secondary'}
          isDisabled={busy}
          onPress={() => onToggleArm(pull)}
          className={armed ? 'text-muted hover:text-danger' : ''}
        >
          {armed ? <LockOpen size={13} /> : <Lock size={13} />}
          {armed ? 'Disarm' : 'Arm auto-merge'}
        </Button>
      </div>
    </div>
  );
}

function StageColumn({
  title,
  count,
  dotClass,
  ariaLabel,
  emptyIcon,
  emptyTitle,
  emptyDescription,
  children,
}: {
  readonly title: string;
  readonly count: number;
  readonly dotClass: string;
  readonly ariaLabel: string;
  readonly emptyIcon: ReactNode;
  readonly emptyTitle: string;
  readonly emptyDescription: string;
  readonly children: ReactNode;
}) {
  return (
    <Kanban.Column>
      <Kanban.ColumnHeader>
        <Kanban.ColumnIndicator>
          <span className={`size-2.5 rounded-full ${dotClass}`} />
        </Kanban.ColumnIndicator>
        <Kanban.ColumnTitle>{title}</Kanban.ColumnTitle>
        <Kanban.ColumnCount className="tabular-nums">
          {count}
        </Kanban.ColumnCount>
      </Kanban.ColumnHeader>
      <Kanban.ColumnBody>
        <Kanban.ScrollShadow className="max-h-[calc(100dvh-250px)]">
          <Kanban.CardList
            aria-label={ariaLabel}
            renderEmptyState={() => (
              <EmptyState size="sm">
                <EmptyState.Header>
                  <EmptyState.Media variant="icon">
                    {emptyIcon}
                  </EmptyState.Media>
                  <EmptyState.Title>{emptyTitle}</EmptyState.Title>
                  <EmptyState.Description>
                    {emptyDescription}
                  </EmptyState.Description>
                </EmptyState.Header>
              </EmptyState>
            )}
          >
            {children}
          </Kanban.CardList>
        </Kanban.ScrollShadow>
      </Kanban.ColumnBody>
    </Kanban.Column>
  );
}

function IssueStageColumn({
  lane,
  issues,
  busy,
  onInspect,
  onPromoteIssue,
  onRemoveIssue,
}: {
  readonly lane: 'triage' | 'queue';
  readonly issues: readonly Issue[];
  readonly busy: boolean;
  readonly onInspect: (item: InspectableItem) => void;
  readonly onPromoteIssue: (issue: Issue) => void;
  readonly onRemoveIssue: (issue: Issue) => void;
}) {
  const isTriage = lane === 'triage';
  return (
    <StageColumn
      title={isTriage ? 'Triage' : 'Queued'}
      count={issues.length}
      dotClass={isTriage ? 'bg-muted' : 'bg-accent'}
      ariaLabel={isTriage ? 'Triage issues' : 'Agent-ready queued issues'}
      emptyIcon={isTriage ? <Tag size={18} /> : <Inbox size={18} />}
      emptyTitle={isTriage ? 'No triage issues' : 'Queue is empty'}
      emptyDescription={
        isTriage
          ? 'Incoming findings appear here before promotion.'
          : 'Promote an issue from Triage to mark it agent-ready.'
      }
    >
      {issues.map((item) => (
        <Kanban.Card
          key={`${lane}-${item.number}`}
          id={`${lane}-${item.number}`}
          textValue={`#${item.number} ${item.title}`}
        >
          <KanbanIssueCard
            issue={item}
            lane={lane}
            busy={busy}
            onInspect={onInspect}
            onPromote={onPromoteIssue}
            onRemove={onRemoveIssue}
          />
        </Kanban.Card>
      ))}
    </StageColumn>
  );
}

function PullStageColumn({
  armed,
  pulls,
  busy,
  onInspect,
  onToggleArm,
}: {
  readonly armed: boolean;
  readonly pulls: readonly Pull[];
  readonly busy: boolean;
  readonly onInspect: (item: InspectableItem) => void;
  readonly onToggleArm: (pull: Pull) => void;
}) {
  const prefix = armed ? 'armed' : 'review';
  return (
    <StageColumn
      title={armed ? 'Merge Lane' : 'In Review'}
      count={pulls.length}
      dotClass={armed ? 'bg-success' : 'bg-warning'}
      ariaLabel={
        armed
          ? 'Armed pull requests in merge lane'
          : 'Unarmed pull requests in review'
      }
      emptyIcon={armed ? <Lock size={18} /> : <GitPullRequest size={18} />}
      emptyTitle={armed ? 'Merge lane clear' : 'Nothing waiting'}
      emptyDescription={
        armed
          ? 'Armed PRs merge automatically once required checks pass.'
          : 'Unarmed open pull requests appear here.'
      }
    >
      {pulls.map((item) => (
        <Kanban.Card
          key={`${prefix}-${item.number}`}
          id={`${prefix}-${item.number}`}
          textValue={`#${item.number} ${item.title}`}
        >
          <KanbanPullCard
            pull={item}
            busy={busy}
            onInspect={onInspect}
            onToggleArm={onToggleArm}
          />
        </Kanban.Card>
      ))}
    </StageColumn>
  );
}

export function PipelineView({
  data,
  busy,
  onInspect,
  onPromoteIssue,
  onRemoveIssue,
  onToggleArm,
}: {
  readonly data: Overview;
  readonly busy: boolean;
  readonly onInspect: (item: InspectableItem) => void;
  readonly onPromoteIssue: (issue: Issue) => void;
  readonly onRemoveIssue: (issue: Issue) => void;
  readonly onToggleArm: (pull: Pull) => void;
}) {
  const [query, setQuery] = useState('');
  const [origin, setOrigin] = useState<PullOriginFilter>('all');

  const triage = (data.triage ?? []).filter((issue) =>
    matches(query, issue.number, `#${issue.number}`, issue.title)
  );
  const queue = sortedQueue(data.queue).filter((issue) =>
    matches(query, issue.number, `#${issue.number}`, issue.title)
  );
  const matchingPulls = (data.pulls ?? []).filter((pull) => {
    if (origin === 'factory' && !isFactoryPull(pull)) return false;
    if (origin === 'human' && isFactoryPull(pull)) return false;
    return matches(
      query,
      pull.number,
      `#${pull.number}`,
      pull.title,
      pull.headRefName
    );
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <FilterInput
          ariaLabel="Filter pipeline items"
          value={query}
          onChange={setQuery}
          placeholder="Filter issues, PRs, or branches…"
          className="w-full sm:max-w-sm"
        />
        <Segment
          aria-label="Filter pull requests by author"
          size="sm"
          selectedKey={origin}
          onSelectionChange={(key) =>
            setOrigin(String(key) as PullOriginFilter)
          }
        >
          <Segment.Item id="all">All PRs</Segment.Item>
          <Segment.Item id="factory">Factory</Segment.Item>
          <Segment.Item id="human">Human</Segment.Item>
        </Segment>
      </div>

      <Kanban size="md" className="pb-2">
        <IssueStageColumn
          lane="triage"
          issues={triage}
          busy={busy}
          onInspect={onInspect}
          onPromoteIssue={onPromoteIssue}
          onRemoveIssue={onRemoveIssue}
        />
        <IssueStageColumn
          lane="queue"
          issues={queue}
          busy={busy}
          onInspect={onInspect}
          onPromoteIssue={onPromoteIssue}
          onRemoveIssue={onRemoveIssue}
        />
        <PullStageColumn
          armed={false}
          pulls={matchingPulls.filter((pull) => !isArmed(pull))}
          busy={busy}
          onInspect={onInspect}
          onToggleArm={onToggleArm}
        />
        <PullStageColumn
          armed
          pulls={matchingPulls.filter(isArmed)}
          busy={busy}
          onInspect={onInspect}
          onToggleArm={onToggleArm}
        />
      </Kanban>
    </div>
  );
}
