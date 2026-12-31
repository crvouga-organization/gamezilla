import {
  ArrowUpRightFromSquare,
  CodeMerge,
  Copy,
  ListCheck,
  Plus,
  Tray,
  Xmark,
} from '@gravity-ui/icons';
import { Drawer } from '@heroui/react';
import type {
  PullRequest,
  Run,
  WorkItem,
} from '@platform/factory-console-shared/overview';
import {
  runDuration,
  runTitle,
  triggerText,
} from '@platform/factory-console-shared/runs';
import {
  relativeTime,
  utcTime,
} from '@platform/factory-console-shared/time-text';
import type { Inspected } from '@platform/factory-console-shared/view-state';
import { workItemFacts } from '@platform/factory-console-shared/work-items';
import type { ReactNode } from 'react';
import { ActionButton } from './layout-parts';
import {
  AuthorChip,
  AutoMergeChip,
  PriorityChip,
  RunChip,
  Tag,
} from './status-chips';
import { useConsole } from './use-console';

function Fact({
  label,
  children,
}: {
  readonly label: string;
  readonly children: ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-6 py-3">
      <dt className="shrink-0 text-xs font-medium text-muted">{label}</dt>
      <dd className="min-w-0 break-words text-right text-sm text-foreground">
        {children}
      </dd>
    </div>
  );
}

function Facts({ children }: { readonly children: ReactNode }) {
  return (
    <dl className="divide-y divide-separator rounded-xl border border-separator bg-surface px-4">
      {children}
    </dl>
  );
}

function Opened({ iso }: { readonly iso: string }) {
  const { now } = useConsole();
  return (
    <Fact label="Opened">
      <span className="tabular-nums">
        {relativeTime(iso, now)} · {utcTime(iso)}
      </span>
    </Fact>
  );
}

function Head({
  chips,
  title,
}: {
  readonly chips: ReactNode;
  readonly title: string;
}) {
  return (
    <Drawer.Header className="flex flex-col gap-3 border-b border-separator pb-4">
      <div className="flex flex-wrap items-center gap-2 pr-10">{chips}</div>
      <Drawer.Heading className="break-words text-base font-semibold leading-snug text-foreground">
        {title}
      </Drawer.Heading>
    </Drawer.Header>
  );
}

function Foot({
  url,
  children,
}: {
  readonly url: string;
  readonly children?: ReactNode;
}) {
  return (
    <Drawer.Footer className="flex flex-wrap items-center justify-end gap-2 border-t border-separator pt-4">
      {children}
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-sm font-medium text-accent transition-colors hover:bg-default"
      >
        Open
        <ArrowUpRightFromSquare width={14} height={14} aria-hidden="true" />
      </a>
    </Drawer.Footer>
  );
}

function LabelList({ tags }: { readonly tags: readonly string[] }) {
  if (tags.length === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      <span className="text-xs font-medium text-muted">Labels</span>
      <div className="flex flex-wrap gap-2">
        {tags.map((tag) => (
          <Tag key={tag} variant="secondary">
            {tag}
          </Tag>
        ))}
      </div>
    </div>
  );
}

function QueueFoot({
  item,
  list,
}: {
  readonly item: WorkItem;
  readonly list: 'queue' | 'triage';
}) {
  const { actions, inspect } = useConsole();
  const act = (run: (item: WorkItem) => void) => () => {
    inspect(undefined);
    run(item);
  };
  return (
    <Foot url={item.url}>
      {list === 'triage' ? (
        <ActionButton
          icon={Plus}
          label="Add to queue"
          tone="primary"
          isDisabled={actions.busy}
          onPress={act(actions.addToQueue)}
        />
      ) : (
        <ActionButton
          icon={Xmark}
          label="Remove from queue"
          tone="danger-soft"
          isDisabled={actions.busy}
          onPress={act(actions.removeFromQueue)}
        />
      )}
    </Foot>
  );
}

function WorkItemDetail({
  item,
  list,
}: {
  readonly item: WorkItem;
  readonly list: 'queue' | 'triage';
}) {
  const facts = workItemFacts(item);
  return (
    <>
      <Head
        title={item.title}
        chips={
          <>
            {list === 'queue' ? (
              <Tag tone="accent" icon={ListCheck}>
                Queue
              </Tag>
            ) : (
              <Tag icon={Tray}>Triage</Tag>
            )}
            {facts.priority && <PriorityChip priority={facts.priority} />}
          </>
        }
      />
      <Drawer.Body className="flex flex-col gap-5 py-5">
        <Facts>
          <Fact label="Work item">
            <span className="font-mono tabular-nums">#{item.id}</span>
          </Fact>
          <Opened iso={item.createdAt} />
        </Facts>
        <LabelList tags={facts.tags} />
      </Drawer.Body>
      <QueueFoot item={item} list={list} />
    </>
  );
}

function PullRequestDetail({ request }: { readonly request: PullRequest }) {
  const { actions, inspect } = useConsole();
  return (
    <>
      <Head
        title={request.title}
        chips={
          <>
            <AutoMergeChip request={request} />
            <AuthorChip request={request} />
          </>
        }
      />
      <Drawer.Body className="flex flex-col gap-5 py-5">
        <Facts>
          <Fact label="Pull request">
            <span className="font-mono tabular-nums">#{request.id}</span>
          </Fact>
          <Fact label="Branch">
            <span className="break-all font-mono text-xs">
              {request.branch}
            </span>
          </Fact>
          <Opened iso={request.createdAt} />
        </Facts>
        <div>
          <ActionButton
            icon={Copy}
            label="Copy branch name"
            tone="ghost"
            onPress={() => actions.copy('branch name', request.branch)}
          />
        </div>
      </Drawer.Body>
      <Foot url={request.url}>
        <ActionButton
          icon={CodeMerge}
          label={request.autoMerge ? 'Disable auto-merge' : 'Enable auto-merge'}
          tone={request.autoMerge ? 'danger-soft' : 'primary'}
          isDisabled={actions.busy}
          onPress={() => {
            inspect(undefined);
            actions.toggleAutoMerge(request);
          }}
        />
      </Foot>
    </>
  );
}

function RunDetail({ run }: { readonly run: Run }) {
  const { now } = useConsole();
  const title = runTitle(run.title);
  return (
    <>
      <Head title={title.pipeline} chips={<RunChip run={run} />} />
      <Drawer.Body className="flex flex-col gap-5 py-5">
        <Facts>
          {title.subject && <Fact label="Subject">{title.subject}</Fact>}
          <Fact label="Trigger">{triggerText(run)}</Fact>
          <Fact label="Started">
            <span className="tabular-nums">
              {relativeTime(run.createdAt, now)} · {utcTime(run.createdAt)}
            </span>
          </Fact>
          <Fact label="Duration">
            <span className="tabular-nums">{runDuration(run, now)}</span>
          </Fact>
          <Fact label="Run">
            <span className="font-mono tabular-nums">{run.id}</span>
          </Fact>
        </Facts>
      </Drawer.Body>
      <Foot url={run.url} />
    </>
  );
}

function Detail({ item }: { readonly item: Inspected }) {
  if (item.kind === 'work-item')
    return <WorkItemDetail item={item.item} list={item.list} />;
  if (item.kind === 'pull-request')
    return <PullRequestDetail request={item.item} />;
  return <RunDetail run={item.item} />;
}

export function DetailDrawer({
  item,
}: {
  readonly item: Inspected | undefined;
}) {
  const { inspect } = useConsole();
  return (
    <Drawer>
      <Drawer.Backdrop
        isOpen={item !== undefined}
        variant="blur"
        onOpenChange={(open) => {
          if (!open) inspect(undefined);
        }}
      >
        <Drawer.Content placement="right">
          <Drawer.Dialog className="w-[28rem] max-w-[92vw] border-l border-separator">
            <Drawer.CloseTrigger />
            {item && <Detail item={item} />}
          </Drawer.Dialog>
        </Drawer.Content>
      </Drawer.Backdrop>
    </Drawer>
  );
}
