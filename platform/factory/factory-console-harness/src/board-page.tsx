import {
  BranchesRight,
  CodeMerge,
  CodePullRequest,
  ListCheck,
  Plus,
  Tray,
  Xmark,
} from '@gravity-ui/icons';
import { Kanban } from '@heroui-pro/react/kanban';
import type {
  Overview,
  PullRequest,
  WorkItem,
} from '@platform/factory-console-shared/overview';
import {
  filterPullRequests,
  type PullRequestFilter,
} from '@platform/factory-console-shared/pull-requests';
import { relativeTime } from '@platform/factory-console-shared/time-text';
import {
  filterWorkItems,
  oldestFirst,
  workItemFacts,
} from '@platform/factory-console-shared/work-items';
import { type ReactNode, useState } from 'react';
import {
  ActionButton,
  type Choice,
  Choices,
  Empty,
  type IconType,
  ItemButton,
  SearchField,
  Toolbar,
} from './layout-parts';
import { AuthorChip, PriorityChip, Tag } from './status-chips';
import { useConsole } from './use-console';

type AuthorFilter = Extract<PullRequestFilter, 'all' | 'factory' | 'person'>;

const AUTHORS: readonly Choice<AuthorFilter>[] = [
  { id: 'all', label: 'All authors' },
  { id: 'factory', label: 'Factory' },
  { id: 'person', label: 'Person' },
];

function CardFrame({
  footer,
  children,
}: {
  readonly footer: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-3">
      {children}
      <div className="flex items-center justify-end border-t border-separator pt-3">
        {footer}
      </div>
    </div>
  );
}

function WorkItemCard({
  item,
  list,
}: {
  readonly item: WorkItem;
  readonly list: 'queue' | 'triage';
}) {
  const { now, inspect, actions } = useConsole();
  const facts = workItemFacts(item);
  const footer =
    list === 'triage' ? (
      <ActionButton
        icon={Plus}
        label="Add to queue"
        isDisabled={actions.busy}
        onPress={() => actions.addToQueue(item)}
      />
    ) : (
      <ActionButton
        icon={Xmark}
        label="Remove"
        tone="ghost"
        isDisabled={actions.busy}
        onPress={() => actions.removeFromQueue(item)}
      />
    );
  return (
    <CardFrame footer={footer}>
      <ItemButton
        id={`#${item.id}`}
        title={item.title}
        clamp
        detail={<span>Opened {relativeTime(item.createdAt, now)}</span>}
        onPress={() => inspect({ kind: 'work-item', list, item })}
      />
      {facts.priority && (
        <div className="flex flex-wrap items-center gap-2">
          <PriorityChip priority={facts.priority} />
        </div>
      )}
    </CardFrame>
  );
}

function PullRequestCard({ request }: { readonly request: PullRequest }) {
  const { now, inspect, actions } = useConsole();
  return (
    <CardFrame
      footer={
        <ActionButton
          icon={CodeMerge}
          label={request.autoMerge ? 'Disable auto-merge' : 'Enable auto-merge'}
          tone={request.autoMerge ? 'ghost' : 'secondary'}
          isDisabled={actions.busy}
          onPress={() => actions.toggleAutoMerge(request)}
        />
      }
    >
      <ItemButton
        id={`#${request.id}`}
        title={request.title}
        clamp
        detail={<span>Opened {relativeTime(request.createdAt, now)}</span>}
        onPress={() => inspect({ kind: 'pull-request', item: request })}
      />
      <div className="flex min-w-0 items-center gap-2">
        <AuthorChip request={request} />
        <span className="flex min-w-0 items-center gap-1.5 font-mono text-xs text-muted">
          <BranchesRight
            width={12}
            height={12}
            aria-hidden="true"
            className="shrink-0"
          />
          <span className="truncate">{request.branch}</span>
        </span>
      </div>
    </CardFrame>
  );
}

function Column({
  title,
  count,
  dot,
  icon,
  empty,
  children,
}: {
  readonly title: string;
  readonly count: number;
  readonly dot: string;
  readonly icon: IconType;
  readonly empty: string;
  readonly children: ReactNode;
}) {
  return (
    <Kanban.Column>
      <Kanban.ColumnHeader>
        <Kanban.ColumnIndicator>
          <span className={`size-2.5 rounded-full ${dot}`} />
        </Kanban.ColumnIndicator>
        <Kanban.ColumnTitle>{title}</Kanban.ColumnTitle>
        <Tag>{count}</Tag>
      </Kanban.ColumnHeader>
      <Kanban.ColumnBody>
        <Kanban.ScrollShadow className="max-h-[calc(100dvh-16rem)]">
          <Kanban.CardList
            aria-label={title}
            renderEmptyState={() => (
              <Empty
                icon={icon}
                title={`${title} is empty`}
                description={empty}
              />
            )}
          >
            {children}
          </Kanban.CardList>
        </Kanban.ScrollShadow>
      </Kanban.ColumnBody>
    </Kanban.Column>
  );
}

function WorkItemColumn({
  list,
  items,
}: {
  readonly list: 'queue' | 'triage';
  readonly items: readonly WorkItem[];
}) {
  const triage = list === 'triage';
  return (
    <Column
      title={triage ? 'Triage' : 'Queue'}
      count={items.length}
      dot={triage ? 'bg-muted' : 'bg-accent'}
      icon={triage ? Tray : ListCheck}
      empty={
        triage
          ? 'New work items wait here until someone adds them to the queue.'
          : 'Add a work item from triage for the factory to take.'
      }
    >
      {items.map((item) => (
        <Kanban.Card
          key={item.id}
          id={`${list}-${item.id}`}
          textValue={`#${item.id} ${item.title}`}
        >
          <WorkItemCard item={item} list={list} />
        </Kanban.Card>
      ))}
    </Column>
  );
}

function PullRequestColumn({
  merging,
  requests,
}: {
  readonly merging: 'on' | 'off';
  readonly requests: readonly PullRequest[];
}) {
  const on = merging === 'on';
  return (
    <Column
      title={on ? 'Auto-merge' : 'In review'}
      count={requests.length}
      dot={on ? 'bg-success' : 'bg-warning'}
      icon={on ? CodeMerge : CodePullRequest}
      empty={
        on
          ? 'Pull requests with auto-merge on merge when their checks pass.'
          : 'Open pull requests without auto-merge wait here.'
      }
    >
      {requests.map((request) => (
        <Kanban.Card
          key={request.id}
          id={`request-${request.id}`}
          textValue={`#${request.id} ${request.title}`}
        >
          <PullRequestCard request={request} />
        </Kanban.Card>
      ))}
    </Column>
  );
}

export function BoardPage({ overview }: { readonly overview: Overview }) {
  const [query, setQuery] = useState('');
  const [author, setAuthor] = useState<AuthorFilter>('all');
  const requests = filterPullRequests(overview.requests, author, query);
  return (
    <>
      <Toolbar>
        <SearchField
          label="Search the board"
          value={query}
          onChange={setQuery}
        />
        <Choices
          label="Pull request author"
          value={author}
          choices={AUTHORS}
          onChange={setAuthor}
        />
      </Toolbar>
      <Kanban size="md" className="factory-console-board pb-2">
        <WorkItemColumn
          list="triage"
          items={filterWorkItems(overview.triage, query)}
        />
        <WorkItemColumn
          list="queue"
          items={filterWorkItems(oldestFirst(overview.queue), query)}
        />
        <PullRequestColumn
          merging="off"
          requests={requests.filter((request) => !request.autoMerge)}
        />
        <PullRequestColumn
          merging="on"
          requests={requests.filter((request) => request.autoMerge)}
        />
      </Kanban>
    </>
  );
}
