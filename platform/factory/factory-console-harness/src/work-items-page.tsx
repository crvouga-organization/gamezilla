import { Card, Table } from '@heroui/react';
import type {
  Overview,
  WorkItem,
} from '@platform/factory-console-shared/overview';
import {
  filterWorkItems,
  oldestFirst,
  workItemFacts,
} from '@platform/factory-console-shared/work-items';
import { Inbox, ListPlus, ListX } from 'lucide-react';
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
import { PriorityChip, Tag } from './status-chips';
import { useConsole } from './use-console';

type List = 'queue' | 'triage';

const TAGS_SHOWN = 2;

function Labels({ item }: { readonly item: WorkItem }) {
  const { priority, tags } = workItemFacts(item);
  const hidden = tags.length - TAGS_SHOWN;
  return (
    <div className="flex items-center gap-2">
      {priority && <PriorityChip priority={priority} />}
      {tags.slice(0, TAGS_SHOWN).map((tag) => (
        <Tag key={tag} variant="secondary">
          <span className="max-w-[10rem] truncate">{tag}</span>
        </Tag>
      ))}
      {hidden > 0 && (
        <span className="whitespace-nowrap text-xs text-muted">+{hidden}</span>
      )}
    </div>
  );
}

function QueueAction({
  item,
  list,
}: {
  readonly item: WorkItem;
  readonly list: List;
}) {
  const { actions } = useConsole();
  return list === 'triage' ? (
    <ActionButton
      icon={ListPlus}
      label="Add to queue"
      isDisabled={actions.busy}
      onPress={() => actions.addToQueue(item)}
    />
  ) : (
    <ActionButton
      icon={ListX}
      label="Remove"
      tone="danger-soft"
      isDisabled={actions.busy}
      onPress={() => actions.removeFromQueue(item)}
    />
  );
}

function ItemRow({
  item,
  list,
}: {
  readonly item: WorkItem;
  readonly list: List;
}) {
  const { now, inspect } = useConsole();
  return (
    <Table.Row id={item.id}>
      <Table.Cell>
        <div className="w-[16rem] sm:w-[22rem] xl:w-[28rem]">
          <ItemButton
            id={`#${item.id}`}
            title={item.title}
            onPress={() => inspect({ kind: 'work-item', list, item })}
          />
        </div>
      </Table.Cell>
      <Table.Cell>
        <Labels item={item} />
      </Table.Cell>
      <Table.Cell>
        <When iso={item.createdAt} now={now} />
      </Table.Cell>
      <Table.Cell>
        <div className="flex items-center justify-end gap-2 whitespace-nowrap">
          <QueueAction item={item} list={list} />
          <OpenLink href={item.url} label="Open work item" />
        </div>
      </Table.Cell>
    </Table.Row>
  );
}

function ItemTable({
  rows,
  list,
}: {
  readonly rows: readonly WorkItem[];
  readonly list: List;
}) {
  return (
    <Table variant="secondary">
      <Table.ScrollContainer>
        <Table.Content aria-label="Work items">
          <Table.Header>
            <Table.Column id="item" isRowHeader>
              Work item
            </Table.Column>
            <Table.Column id="labels">Labels</Table.Column>
            <Table.Column id="opened">Opened</Table.Column>
            <Table.Column id="actions" className="text-right">
              Queue action
            </Table.Column>
          </Table.Header>
          <Table.Body>
            {rows.map((item) => (
              <ItemRow key={item.id} item={item} list={list} />
            ))}
          </Table.Body>
        </Table.Content>
      </Table.ScrollContainer>
    </Table>
  );
}

export function WorkItemsPage({ overview }: { readonly overview: Overview }) {
  const [list, setList] = useState<List>('queue');
  const [query, setQuery] = useState('');
  const lists: readonly Choice<List>[] = [
    { id: 'queue', label: 'Queue', count: overview.queue?.length ?? 0 },
    { id: 'triage', label: 'Triage', count: overview.triage?.length ?? 0 },
  ];
  const source =
    list === 'queue' ? oldestFirst(overview.queue) : overview.triage;
  const rows = filterWorkItems(source, query);
  return (
    <>
      <Toolbar>
        <SearchField
          label="Search work items"
          value={query}
          onChange={setQuery}
        />
        <Choices
          label="Work item list"
          value={list}
          choices={lists}
          onChange={setList}
        />
      </Toolbar>
      <Card className="overflow-hidden border border-separator p-0">
        {rows.length === 0 ? (
          <Empty
            icon={Inbox}
            title="No work items here"
            description={
              list === 'queue'
                ? 'Add a work item from triage for the factory to take.'
                : 'New work items wait here until someone adds them to the queue.'
            }
          />
        ) : (
          <ItemTable rows={rows} list={list} />
        )}
      </Card>
    </>
  );
}
