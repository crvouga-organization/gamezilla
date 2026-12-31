import {
  ArrowRotateLeft,
  ArrowsRotateRight,
  CodePullRequest,
  ListCheck,
  Magnifier,
  Pause,
  Play,
} from '@gravity-ui/icons';
import { Kbd } from '@heroui/react';
import { Command } from '@heroui-pro/react/command';
import type { Overview } from '@platform/factory-console-shared/overview';
import {
  type Inspected,
  PAGES,
} from '@platform/factory-console-shared/view-state';
import type { IconType } from './layout-parts';
import { PAGE_INFO } from './shell';
import { useConsole } from './use-console';

const LISTED = 12;

type Pick = (run: () => void) => void;

function Entry({
  id,
  icon: Icon,
  label,
  number,
  onAction,
}: {
  readonly id: string;
  readonly icon: IconType;
  readonly label: string;
  readonly number?: string;
  readonly onAction: () => void;
}) {
  return (
    <Command.Item
      id={id}
      textValue={number ? `${number} ${label}` : label}
      onAction={onAction}
    >
      <span className="flex min-w-0 items-center gap-3">
        <Icon
          width={15}
          height={15}
          aria-hidden="true"
          className="shrink-0 text-muted"
        />
        {number && (
          <span className="shrink-0 font-mono text-xs text-muted tabular-nums">
            {number}
          </span>
        )}
        <span className="truncate">{label}</span>
      </span>
    </Command.Item>
  );
}

function ActionEntries({ pick }: { readonly pick: Pick }) {
  const { data, actions, open } = useConsole();
  return (
    <Command.Group heading="Actions">
      <Entry
        id="start-run"
        icon={Play}
        label="Start run"
        onAction={() => pick(actions.startRun)}
      />
      {data.overview?.status?.paused ? (
        <Entry
          id="resume"
          icon={ArrowRotateLeft}
          label="Resume the factory"
          onAction={() => pick(actions.resume)}
        />
      ) : (
        <Entry
          id="pause"
          icon={Pause}
          label="Pause the factory"
          onAction={() => pick(() => open('pause'))}
        />
      )}
      <Entry
        id="refresh"
        icon={ArrowsRotateRight}
        label="Refresh"
        onAction={() => pick(data.refresh)}
      />
    </Command.Group>
  );
}

function PageEntries({ pick }: { readonly pick: Pick }) {
  const { navigate } = useConsole();
  return (
    <Command.Group heading="Pages">
      {PAGES.map((page) => (
        <Entry
          key={page}
          id={`page-${page}`}
          icon={PAGE_INFO[page].icon}
          label={PAGE_INFO[page].title}
          onAction={() => pick(() => navigate(page))}
        />
      ))}
    </Command.Group>
  );
}

type Listed = Exclude<Inspected, { readonly kind: 'run' }>;

function items(overview: Overview | undefined): readonly Listed[] {
  const requests = (overview?.requests ?? []).map(
    (item): Listed => ({ kind: 'pull-request', item })
  );
  const queue = (overview?.queue ?? []).map(
    (item): Listed => ({ kind: 'work-item', list: 'queue', item })
  );
  const triage = (overview?.triage ?? []).map(
    (item): Listed => ({ kind: 'work-item', list: 'triage', item })
  );
  return [
    ...requests.slice(0, LISTED),
    ...queue.slice(0, LISTED),
    ...triage.slice(0, LISTED),
  ];
}

function ItemEntries({ pick }: { readonly pick: Pick }) {
  const { data, inspect } = useConsole();
  const found = items(data.overview);
  if (found.length === 0) return null;
  return (
    <>
      <Command.Separator />
      <Command.Group heading="Pull requests and work items">
        {found.map((entry) => (
          <Entry
            key={`${entry.kind}-${entry.item.id}`}
            id={`${entry.kind}-${entry.item.id}`}
            icon={entry.kind === 'pull-request' ? CodePullRequest : ListCheck}
            number={`#${entry.item.id}`}
            label={entry.item.title}
            onAction={() => pick(() => inspect(entry))}
          />
        ))}
      </Command.Group>
    </>
  );
}

export function CommandPalette({
  isOpen,
  onClose,
}: {
  readonly isOpen: boolean;
  readonly onClose: () => void;
}) {
  const pick: Pick = (run) => {
    onClose();
    run();
  };
  return (
    <Command>
      <Command.Backdrop
        isOpen={isOpen}
        variant="blur"
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
      >
        <Command.Container size="md">
          <Command.Dialog>
            <Command.Header>
              <Command.InputGroup>
                <Command.InputGroup.Prefix>
                  <Magnifier
                    width={16}
                    height={16}
                    aria-hidden="true"
                    className="text-muted"
                  />
                </Command.InputGroup.Prefix>
                <Command.InputGroup.Input placeholder="Search pages, pull requests, work items and actions…" />
                <Command.InputGroup.ClearButton />
              </Command.InputGroup>
            </Command.Header>
            <Command.List
              renderEmptyState={() => (
                <div className="py-10 text-center text-sm text-muted">
                  Nothing matches.
                </div>
              )}
            >
              <ActionEntries pick={pick} />
              <Command.Separator />
              <PageEntries pick={pick} />
              <ItemEntries pick={pick} />
            </Command.List>
            <Command.Footer className="flex items-center justify-end gap-2 text-xs text-muted">
              <Kbd>
                <Kbd.Content>Esc</Kbd.Content>
              </Kbd>
              <span>to close</span>
            </Command.Footer>
          </Command.Dialog>
        </Command.Container>
      </Command.Backdrop>
    </Command>
  );
}
