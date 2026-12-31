import {
  ArrowRotateLeft,
  BranchesRight,
  CodeMerge,
  CodePullRequest,
} from '@gravity-ui/icons';
import { Card, Table } from '@heroui/react';
import type {
  Overview,
  PullRequest,
} from '@platform/factory-console-shared/overview';
import {
  countPullRequests,
  filterPullRequests,
  type PullRequestFilter,
} from '@platform/factory-console-shared/pull-requests';
import { useState } from 'react';
import {
  ActionButton,
  type Choice,
  Choices,
  Empty,
  ItemButton,
  OpenLink,
  SearchField,
  Toolbar,
  When,
} from './layout-parts';
import { AuthorChip, AutoMergeChip } from './status-chips';
import { useConsole } from './use-console';

const LABELS: Readonly<Record<PullRequestFilter, string>> = {
  all: 'All',
  'auto-merge': 'Auto-merge on',
  manual: 'Auto-merge off',
  factory: 'Factory',
  person: 'Person',
};

const ORDER: readonly PullRequestFilter[] = [
  'all',
  'auto-merge',
  'manual',
  'factory',
  'person',
];

function choices(overview: Overview): readonly Choice<PullRequestFilter>[] {
  const counts = countPullRequests(overview.requests);
  return ORDER.map((id) => ({ id, label: LABELS[id], count: counts[id] }));
}

function TitleCell({ request }: { readonly request: PullRequest }) {
  const { inspect } = useConsole();
  return (
    <div className="w-[16rem] sm:w-[22rem] xl:w-[30rem]">
      <ItemButton
        id={`#${request.id}`}
        title={request.title}
        detail={
          <>
            <BranchesRight
              width={12}
              height={12}
              aria-hidden="true"
              className="shrink-0"
            />
            <span className="truncate font-mono">{request.branch}</span>
          </>
        }
        onPress={() => inspect({ kind: 'pull-request', item: request })}
      />
    </div>
  );
}

function RequestRow({ request }: { readonly request: PullRequest }) {
  const { now, actions } = useConsole();
  return (
    <Table.Row id={request.id}>
      <Table.Cell>
        <TitleCell request={request} />
      </Table.Cell>
      <Table.Cell>
        <AuthorChip request={request} />
      </Table.Cell>
      <Table.Cell>
        <AutoMergeChip request={request} />
      </Table.Cell>
      <Table.Cell>
        <When iso={request.createdAt} now={now} />
      </Table.Cell>
      <Table.Cell>
        <div className="flex items-center justify-end gap-2 whitespace-nowrap">
          <ActionButton
            icon={CodeMerge}
            label={request.autoMerge ? 'Disable' : 'Enable'}
            tone={request.autoMerge ? 'danger-soft' : 'secondary'}
            isDisabled={actions.busy}
            onPress={() => actions.toggleAutoMerge(request)}
          />
          <OpenLink href={request.url} label="Open pull request" />
        </div>
      </Table.Cell>
    </Table.Row>
  );
}

function RequestTable({ rows }: { readonly rows: readonly PullRequest[] }) {
  return (
    <Table variant="secondary">
      <Table.ScrollContainer>
        <Table.Content aria-label="Open pull requests">
          <Table.Header>
            <Table.Column id="request" isRowHeader>
              Pull request
            </Table.Column>
            <Table.Column id="author">Author</Table.Column>
            <Table.Column id="auto-merge">Auto-merge</Table.Column>
            <Table.Column id="opened">Opened</Table.Column>
            <Table.Column id="actions" className="text-right">
              Auto-merge action
            </Table.Column>
          </Table.Header>
          <Table.Body>
            {rows.map((request) => (
              <RequestRow key={request.id} request={request} />
            ))}
          </Table.Body>
        </Table.Content>
      </Table.ScrollContainer>
    </Table>
  );
}

export function PullRequestsPage({
  overview,
}: {
  readonly overview: Overview;
}) {
  const [filter, setFilter] = useState<PullRequestFilter>('all');
  const [query, setQuery] = useState('');
  const rows = filterPullRequests(overview.requests, filter, query);
  const reset = () => {
    setQuery('');
    setFilter('all');
  };
  return (
    <>
      <Toolbar>
        <SearchField
          label="Search pull requests"
          value={query}
          onChange={setQuery}
        />
        <Choices
          label="Filter pull requests"
          value={filter}
          choices={choices(overview)}
          onChange={setFilter}
        />
      </Toolbar>
      <Card className="overflow-hidden border border-separator p-0">
        {rows.length === 0 ? (
          <Empty
            icon={CodePullRequest}
            title="No pull requests match"
            description="Clear the search or choose another filter."
            action={
              <ActionButton
                icon={ArrowRotateLeft}
                label="Reset"
                onPress={reset}
              />
            }
          />
        ) : (
          <RequestTable rows={rows} />
        )}
      </Card>
    </>
  );
}
